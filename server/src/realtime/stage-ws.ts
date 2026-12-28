import { randomInt } from 'node:crypto'
import type { WebSocket } from '@fastify/websocket'
import type { PrismaClient } from '@volleyball-monitoring/db'
import { UserRole } from '@volleyball-monitoring/db/client'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'

interface StageDependencies {
  authenticate(request: FastifyRequest): Promise<{ userId: string; role: UserRole } | null>
  database: Pick<PrismaClient, 'match'>
}

const PAIR_MS = 120_000
const MAX_BYTES = 32 * 1024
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
  z.object({ type: z.literal('join'), code: z.string().regex(/^\d{8}$/u) }).strict(),
])

// Only small trees of display settings and status. Never accept picture bytes or media URLs.
function isSetting(value: unknown, depth = 0): boolean {
  if (depth > 8 || Array.isArray(value)) return false
  if (typeof value === 'string')
    return value.length <= 512 && !/^(?:data:|blob:|https?:)/iu.test(value)
  if (!value || typeof value !== 'object') return true
  return Object.entries(value).every(
    ([key, child]) =>
      /^[a-z][a-zA-Z0-9]{0,47}$/u.test(key) &&
      !['picture', 'jpeg', 'video', 'frames', 'media', 'constructor', 'prototype'].includes(key) &&
      isSetting(child, depth + 1),
  )
}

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

interface Client {
  socket: WebSocket
  scope: string
  stage: boolean
  peer?: Client
}
interface Ticket {
  host: Client
  expiresAt: number
  timeout: ReturnType<typeof setTimeout>
}

/** Single server replica. A code, pairing and all controls die with the sockets. */
export const stageWebSocketRoutes =
  (deps: StageDependencies): FastifyPluginAsync =>
  async app => {
    const tickets = new Map<string, Ticket>()
    const attempts = new Map<string, number>()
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
          client.peer?.socket.close(1000, 'peer disconnected')
        })

        socket.on('message', (raw, binary) => {
          if (socket.readyState !== 1) return
          if (binary || !Buffer.isBuffer(raw)) return socket.close(1003)
          if (raw.length > MAX_BYTES) return socket.close(1009)
          if (Date.now() >= resetAt) {
            remaining = 60
            resetAt = Date.now() + 1000
          }
          if (--remaining < 0) return reject('RATE_LIMITED')
          let value: unknown
          try {
            value = JSON.parse(raw.toString())
          } catch {
            return socket.close(1007)
          }

          if (client.peer) {
            const peer = client.peer.socket
            const parsed = (client.stage ? fromStage : fromDirector).safeParse(value)
            if (!parsed.success || !isSetting(parsed.data)) return socket.close(1008)
            if (peer.readyState !== 1 || peer.bufferedAmount > MAX_BYTES * 4)
              return socket.close(1008)
            peer.send(JSON.stringify(parsed.data))
            return
          }
          if (client.stage) return socket.close(1008)
          const hello = start.safeParse(value)
          if (!hello.success) return reject('INVALID_CODE')
          clearTimeout(timeout)
          if (hello.data.type === 'host') {
            client.stage = true
            do {
              code = String(randomInt(10_000_000, 100_000_000))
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
          client.peer = ticket.host
          ticket.host.peer = client
          ticket.host.socket.send(JSON.stringify({ type: 'paired' }))
          socket.send(JSON.stringify({ type: 'paired' }))
        })
      },
    )
  }
