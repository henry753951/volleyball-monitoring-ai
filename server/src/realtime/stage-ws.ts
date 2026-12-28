import { randomBytes, randomInt } from 'node:crypto'
import type { WebSocket } from '@fastify/websocket'
import { isStageSetting, STAGE_RELAY_BYTES } from '@volleyball-monitoring/contracts'
import type { PrismaClient } from '@volleyball-monitoring/db'
import { UserRole } from '@volleyball-monitoring/db/client'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'

interface StageDependencies {
  authenticate(request: FastifyRequest): Promise<{ userId: string; role: UserRole } | null>
  database: Pick<PrismaClient, 'match'>
}

const PAIR_MS = 120_000
const MAX_BYTES = STAGE_RELAY_BYTES
/** A phone that was locked or left the hall for a moment finds its big screen again. */
const AWAY_MS = 15 * 60_000
const MAX_TRIES = 5
const matchQuery = z.object({ matchId: z.string().uuid() }).strict()
const fields = z.record(z.string(), z.unknown())
const control = z.union([
  z.object({ action: z.enum(['toggle', 'restart', 'again', 'previous', 'next']) }).strict(),
  z.object({ action: z.literal('seek'), at: z.number().nonnegative() }).strict(),
])
const fromDirector = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ask') }).strict(),
  z.object({ type: z.literal('control'), control }).strict(),
  z.object({ type: z.literal('prepare'), scene: fields.nullable() }).strict(),
  z.object({ type: z.literal('cue'), cue: fields }).strict(),
  z.object({ type: z.literal('layers'), layers: fields }).strict(),
  z.object({ type: z.literal('motion'), motion: fields }).strict(),
])
const fromStage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('snapshot'), snapshot: fields }).strict(),
  z.object({ type: z.literal('alive'), showing: z.string(), air: fields.optional() }).strict(),
  z.object({ type: z.literal('ack'), id: z.string(), at: z.number() }).strict(),
  z.object({ type: z.literal('health'), health: fields }).strict(),
  z.object({ type: z.literal('failed'), scene: fields }).strict(),
  z.object({ type: z.literal('transport'), transport: fields }).strict(),
  z.object({ type: z.literal('bye') }).strict(),
])
const start = z.discriminatedUnion('type', [
  z.object({ type: z.literal('host') }).strict(),
  z.object({ type: z.literal('join'), code: z.string().regex(/^\d{6}$/u) }).strict(),
  z
    .object({
      type: z.literal('resume'),
      key: z.string().regex(/^[\w-]{32}$/u),
      as: z.enum(['stage', 'director']),
    })
    .strict(),
])

function sameOrigin(request: FastifyRequest) {
  const { host, origin } = request.headers
  if (!host || !origin) return false
  // The TLS ingress preserves Host. The same installation can have multiple public names.
  const secure =
    process.env.NODE_ENV === 'production' ||
    request.protocol === 'https' ||
    request.headers['x-forwarded-proto'] === 'https' ||
    process.env.WEB_ORIGIN?.startsWith('https://')
  return origin === (secure ? 'https://' : 'http://') + host
}

async function authorizedUser(deps: StageDependencies, request: FastifyRequest, matchId: string) {
  const user = await deps.authenticate(request)
  if (!user || (user.role !== UserRole.ADMIN && user.role !== UserRole.OPERATOR)) return null
  const match = await deps.database.match.findFirst({
    where: {
      id: matchId,
      deletionRequestedAt: null,
      ...(user.role === UserRole.ADMIN
        ? {}
        : {
            members: {
              some: { userId: user.userId, role: { in: [UserRole.ADMIN, UserRole.OPERATOR] } },
            },
          }),
    },
    select: { id: true },
  })
  return match ? user.userId : null
}

type Side = 'stage' | 'director'
interface Client {
  socket: WebSocket
  scope: string
  stage: boolean
  link?: Link | undefined
}
/** One screen and one phone. It outlives a socket for a while, but not the login behind it. */
interface Link {
  key: string
  scope: string
  sides: Partial<Record<Side, Client>>
  timeout?: ReturnType<typeof setTimeout>
}
interface Ticket {
  host: Client
  expiresAt: number
  timeout: ReturnType<typeof setTimeout>
}

/** Single server replica: codes and pairs are kept in memory, so a restart asks to pair again. */
export const stageWebSocketRoutes =
  (deps: StageDependencies): FastifyPluginAsync =>
  async app => {
    const tickets = new Map<string, Ticket>()
    const attempts = new Map<string, number>()
    const links = new Map<string, Link>()
    const sideOf = (client: Client): Side => (client.stage ? 'stage' : 'director')
    const otherOf = (client: Client) =>
      client.link?.sides[client.stage ? 'director' : 'stage'] ?? null
    function end(link: Link) {
      clearTimeout(link.timeout)
      links.delete(link.key)
      for (const client of Object.values(link.sides)) {
        client.link = undefined
        client.socket.close(1000, 'ended')
      }
    }
    /** Both are there: the screen answers with everything that it shows. */
    function greet(link: Link) {
      clearTimeout(link.timeout)
      for (const client of Object.values(link.sides))
        client.socket.send(JSON.stringify({ type: 'paired', key: link.key }))
    }
    function leave(client: Client) {
      const { link } = client
      if (!link || link.sides[sideOf(client)] !== client) return
      delete link.sides[sideOf(client)]
      otherOf(client)?.socket.send(JSON.stringify({ type: 'away' }))
      clearTimeout(link.timeout)
      link.timeout = setTimeout(() => end(link), AWAY_MS)
      link.timeout.unref()
    }
    const admitted = new WeakMap<FastifyRequest, { userId: string; matchId: string }>()
    const connections = new Map<string, number>()

    app.get(
      '/ws/stage',
      {
        websocket: true,
        async preValidation(request, reply) {
          const query = matchQuery.safeParse(request.query)
          if (!request.ws || !sameOrigin(request) || !query.success) return reply.code(403).send()
          const matchId = query.data.matchId.toLowerCase()
          const userId = await authorizedUser(deps, request, matchId)
          if (!userId) return reply.code(403).send()
          admitted.set(request, { userId, matchId })
        },
      },
      (socket, request) => {
        const auth = admitted.get(request)
        if (!auth) return socket.close(1008)
        const { userId, matchId } = auth
        const client: Client = {
          socket,
          scope: JSON.stringify([request.headers.origin, userId, matchId]),
          stage: false,
        }
        function reject(code: 'EXPIRED' | 'INVALID_CODE' | 'RATE_LIMITED') {
          socket.send(JSON.stringify({ type: 'error', code }))
          socket.close(1008, code)
        }
        const count = connections.get(userId) ?? 0
        if (count >= 10) return reject('RATE_LIMITED')
        connections.set(userId, count + 1)

        let code = ''
        let alive = true
        let timeout = setTimeout(() => socket.close(1008), 10_000)
        let remaining = 60
        let resetAt = Date.now() + 1000
        socket.on('pong', () => {
          alive = true
        })
        const heartbeat = setInterval(() => {
          if (!alive) return socket.terminate()
          alive = false
          socket.ping()
          // A logout or loss of operator privileges also ends an established pairing.
          void authorizedUser(deps, request, matchId)
            .then(current => {
              if (current !== userId) socket.close(1008)
            })
            .catch(() => socket.close(1011))
        }, 30_000)
        socket.on('error', () => socket.terminate())
        socket.once('close', () => {
          clearTimeout(timeout)
          clearInterval(heartbeat)
          if (tickets.get(code)?.host === client) tickets.delete(code)
          const left = (connections.get(userId) ?? 1) - 1
          if (left) connections.set(userId, left)
          else connections.delete(userId)
          leave(client)
        })

        /** A message that no page of ours sends: then nothing of this pair is trusted any more. */
        function refuse(status: number) {
          const { link } = client
          if (link) {
            delete link.sides[sideOf(client)]
            client.link = undefined
            end(link)
          }
          socket.close(status)
        }
        socket.on('message', (raw, binary) => {
          if (socket.readyState !== 1) return
          if (binary || !Buffer.isBuffer(raw)) return refuse(1003)
          if (raw.length > MAX_BYTES) return refuse(1009)
          if (Date.now() >= resetAt) {
            remaining = 60
            resetAt = Date.now() + 1000
          }
          if (--remaining < 0) return reject('RATE_LIMITED')
          let value: unknown
          try {
            value = JSON.parse(raw.toString())
          } catch {
            return refuse(1007)
          }

          if (client.link) {
            // Said by a person. Everything else is only a line that broke.
            if (value && typeof value === 'object' && 'type' in value && value.type === 'end')
              return end(client.link)
            const parsed = (client.stage ? fromStage : fromDirector).safeParse(value)
            if (!parsed.success || !isStageSetting(parsed.data)) return refuse(1008)
            const peer = otherOf(client)?.socket
            if (!peer) return
            if (peer.readyState !== 1 || peer.bufferedAmount > MAX_BYTES * 4) return refuse(1008)
            peer.send(JSON.stringify(parsed.data))
            return
          }
          if (client.stage) return socket.close(1008)
          const hello = start.safeParse(value)
          if (!hello.success) return reject('INVALID_CODE')
          clearTimeout(timeout)
          if (hello.data.type === 'resume') {
            const link = links.get(hello.data.key)
            if (!link || link.scope !== client.scope) return reject('EXPIRED')
            client.stage = hello.data.as === 'stage'
            // The old line may not have noticed yet that it is dead.
            const before = link.sides[hello.data.as]
            link.sides[hello.data.as] = client
            client.link = link
            if (before) {
              before.link = undefined
              before.socket.terminate()
            }
            if (otherOf(client)) greet(link)
            else socket.send(JSON.stringify({ type: 'away' }))
            return
          }
          if (hello.data.type === 'host') {
            client.stage = true
            do {
              code = String(randomInt(100_000, 1_000_000))
            } while (tickets.has(code))
            const expiresAt = Date.now() + PAIR_MS
            timeout = setTimeout(() => {
              tickets.delete(code)
              reject('EXPIRED')
            }, PAIR_MS)
            tickets.set(code, { host: client, expiresAt, timeout })
            socket.send(JSON.stringify({ type: 'code', code, expiresAt }))
            return
          }

          // Failed attempts count across reconnects and matches for the logged-in account.
          const tries = attempts.get(userId) ?? 0
          if (tries >= MAX_TRIES) return reject('RATE_LIMITED')
          const ticket = tickets.get(hello.data.code)
          if (
            !ticket ||
            ticket.host.scope !== client.scope ||
            ticket.expiresAt <= Date.now() ||
            ticket.host.socket.readyState !== 1
          ) {
            attempts.set(userId, tries + 1)
            if (!tries) setTimeout(() => attempts.delete(userId), 60_000).unref()
            return reject('INVALID_CODE')
          }
          clearTimeout(ticket.timeout)
          tickets.delete(hello.data.code)
          const link: Link = {
            key: randomBytes(24).toString('base64url'),
            scope: client.scope,
            sides: { stage: ticket.host, director: client },
          }
          links.set(link.key, link)
          client.link = ticket.host.link = link
          greet(link)
        })
      },
    )
  }
