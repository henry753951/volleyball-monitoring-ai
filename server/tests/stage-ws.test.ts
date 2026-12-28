import { once } from 'node:events'
import websocket from '@fastify/websocket'
import { WebSocket } from 'ws'
import { UserRole } from '@volleyball-monitoring/db/client'
import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stageWebSocketRoutes } from '../src/realtime/stage-ws.js'

const matchId = '4ddc587f-06ec-4b48-84e6-7cf87b2fb86b'
const other = 'cbef46f4-bfb0-4d51-8560-45b4653d16ce'
const host = 'site.test'
async function message(socket: WebSocket) {
  const [raw] = await once(socket, 'message')
  return JSON.parse(String(raw))
}
function send(socket: WebSocket, payload: object) {
  const next = message(socket)
  socket.send(JSON.stringify(payload))
  return next
}

describe('paired stage control', () => {
  let app: ReturnType<typeof Fastify>
  let base: string
  const sockets: WebSocket[] = []
  const findFirst = vi.fn()
  beforeEach(async () => {
    vi.stubEnv('WEB_ORIGIN', 'https://other-name.test')
    findFirst.mockReset().mockResolvedValue({ id: matchId })
    app = Fastify()
    await app.register(websocket)
    await app.register(
      stageWebSocketRoutes({
        database: { match: { findFirst } } as unknown as Parameters<
          typeof stageWebSocketRoutes
        >[0]['database'],
        authenticate: async req => {
          const userId = req.headers['x-test-user']
          if (!userId) return null
          return {
            userId: String(userId),
            role: (req.headers['x-test-role'] ?? UserRole.OPERATOR) as UserRole,
          }
        },
      }),
    )
    base = (await app.listen({ port: 0, host: '127.0.0.1' })).replace('http:', 'ws:')
  })
  afterEach(async () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    for (const socket of sockets.splice(0)) socket.terminate()
    await app.close()
  })

  async function open(
    id = matchId,
    user = 'account',
    origin = 'https://' + host,
    role: UserRole = UserRole.OPERATOR,
  ) {
    const socket = new WebSocket(base + '/ws/stage?matchId=' + id, {
      headers: { host, origin, 'x-test-user': user, 'x-test-role': role },
    })
    await once(socket, 'open')
    sockets.push(socket)
    return socket
  }
  async function ticket() {
    const stage = await open()
    const issued = await send(stage, { type: 'host' })
    expect(issued.type).toBe('code')
    expect(issued.code).toMatch(/^\d{6}$/)
    expect(issued.expiresAt - Date.now()).toBeGreaterThan(119_000)
    return { stage, code: issued.code as string }
  }
  async function pair() {
    const { stage, code } = await ticket()
    const director = await open()
    const confirmed = message(stage)
    const { type, key } = await send(director, { type: 'join', code })
    expect(type).toBe('paired')
    expect(await confirmed).toEqual({ type, key })
    return { stage, director, code, key: key as string }
  }

  it('rejects cross-origin handshakes, invalid matches, logged out sessions and spectators before upgrade', async () => {
    await expect(open(matchId, 'account', 'https://other-name.test')).rejects.toThrow('403')
    await expect(open(matchId, 'account', 'http://site.test')).rejects.toThrow('403')
    await expect(open('wrong')).rejects.toThrow('403')
    await expect(open(matchId, '')).rejects.toThrow('403')
    await expect(open(matchId, 'account', undefined, UserRole.VIEWER)).rejects.toThrow('403')
    expect(findFirst).not.toHaveBeenCalled()
    findFirst.mockResolvedValue(null)
    await expect(open()).rejects.toThrow('403')
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: matchId,
        deletionRequestedAt: null,
        members: { some: { userId: 'account', role: { in: [UserRole.ADMIN, UserRole.OPERATOR] } } },
      },
      select: { id: true },
    })
  })

  it('limits admin access to existing matches', async () => {
    await open(matchId, 'admin', undefined, UserRole.ADMIN)
    expect(findFirst.mock.calls[0]?.[0].where).toEqual({ id: matchId, deletionRequestedAt: null })
  })

  it('binds one code to one account, match and single pair', async () => {
    const { stage, code } = await ticket()
    for (const socket of [await open(other), await open(matchId, 'elsewhere')]) {
      expect(await send(socket, { type: 'join', code })).toEqual({
        type: 'error',
        code: 'INVALID_CODE',
      })
    }
    const director = await open()
    const ok = message(stage)
    expect(await send(director, { type: 'join', code })).toMatchObject({ type: 'paired' })
    expect(await ok).toMatchObject({ type: 'paired' })
    expect(await send(await open(), { type: 'join', code })).toEqual({
      type: 'error',
      code: 'INVALID_CODE',
    })
    const closed = once(stage, 'close')
    director.send(JSON.stringify({ type: 'end' }))
    await closed
  })

  it('finds the other device again after a broken line, but only the same account', async () => {
    const { stage, director, key } = await pair()
    const away = message(stage)
    director.terminate()
    expect(await away).toEqual({ type: 'away' })
    const stranger = await open(matchId, 'elsewhere')
    expect(await send(stranger, { type: 'resume', key, as: 'director' })).toEqual({
      type: 'error',
      code: 'EXPIRED',
    })
    const back = message(stage)
    const again = await open()
    expect(await send(again, { type: 'resume', key, as: 'director' })).toEqual({
      type: 'paired',
      key,
    })
    expect(await back).toEqual({ type: 'paired', key })
    const ask = message(stage)
    again.send(JSON.stringify({ type: 'ask' }))
    expect(await ask).toEqual({ type: 'ask' })
  })

  it('gives a line that is only half dead to the one who comes back', async () => {
    const { stage, director, key } = await pair()
    const gone = once(director, 'close')
    const again = await open()
    const paired = message(stage)
    expect(await send(again, { type: 'resume', key, as: 'director' })).toMatchObject({
      type: 'paired',
    })
    await gone
    expect(await paired).toMatchObject({ type: 'paired' })
    // The screen may go as well; the phone is told and waits.
    const away = message(again)
    stage.terminate()
    expect(await away).toEqual({ type: 'away' })
    again.send(JSON.stringify({ type: 'ask' }))
    expect(again.readyState).toBe(1)
  })

  it('relays controls and state in their intended direction', async () => {
    const { stage, director } = await pair()
    const motion = { angle: 35, view: 'figure', masks: false }
    for (const payload of [
      { type: 'ask' },
      { type: 'control', control: { action: 'seek', at: 1.25 } },
      { type: 'motion', motion },
      { type: 'prepare', scene: null },
      { type: 'cue', cue: { scene: { kind: 'live' }, reel: { kinds: ['spike', 'block'] } } },
    ]) {
      const event = message(stage)
      director.send(JSON.stringify(payload))
      expect(await event).toEqual(payload)
    }
    for (const payload of [
      {
        type: 'snapshot',
        snapshot: {
          motion,
          cue: { layers: { on: true } },
          health: null,
          transport: null,
          prepared: null,
        },
      },
      { type: 'alive', showing: 'live', air: { sceneId: 's', scene: { kind: 'live' }, at: 1 } },
      { type: 'ack', id: 'abc', at: 1 },
    ]) {
      const event = message(director)
      stage.send(JSON.stringify(payload))
      expect(await event).toEqual(payload)
    }
  })

  it('invalidates an unused code when the host disconnects', async () => {
    const { stage, code } = await ticket()
    const closed = once(stage, 'close')
    stage.close()
    await closed
    expect(await send(await open(), { type: 'join', code })).toEqual({
      type: 'error',
      code: 'INVALID_CODE',
    })
  })

  it('rejects an expired code even if the cleanup timer has not run', async () => {
    const { code } = await ticket()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_001)
    expect(await send(await open(), { type: 'join', code })).toEqual({
      type: 'error',
      code: 'INVALID_CODE',
    })
  })

  it('expires an unclaimed ticket and keeps an established pair connected', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { stage, director } = await pair()
    const idle = await ticket()
    const expired = message(idle.stage)
    await vi.advanceTimersByTimeAsync(120_001)
    expect(await expired).toEqual({ type: 'error', code: 'EXPIRED' })
    const ask = message(stage)
    director.send(JSON.stringify({ type: 'ask' }))
    expect(await ask).toEqual({ type: 'ask' })
  })

  it('disconnects both devices when match access is revoked', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { stage, director } = await pair()
    const closed = Promise.all([once(stage, 'close'), once(director, 'close')])
    findFirst.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(30_000)
    await closed
  })

  it('counts guesses across reconnects without locking out a different user', async () => {
    const join = { type: 'join', code: '000000' }
    for (let i = 0; i < 5; i++) expect((await send(await open(), join)).code).toBe('INVALID_CODE')
    expect((await send(await open(other), join)).code).toBe('RATE_LIMITED')
    expect((await send(await open(matchId, 'another'), join)).code).toBe('INVALID_CODE')
  })

  it.each([
    ['binary', Buffer.from('video'), 1003],
    ['oversize', 'x'.repeat(32769), 1009],
    ['malformed', '{', 1007],
    ['wrong direction', JSON.stringify({ type: 'alive', showing: 'live' }), 1008],
    ['picture', JSON.stringify({ type: 'picture', jpeg: 'bytes' }), 1008],
    [
      'embedded media',
      JSON.stringify({ type: 'cue', cue: { image: 'data:image/png;base64,abc' } }),
      1008,
    ],
    ['motion frames', JSON.stringify({ type: 'motion', motion: { frames: [1, 2] } }), 1008],
    ['invalid control', JSON.stringify({ type: 'control', control: { action: 'eval' } }), 1008],
  ] as const)('closes both ends on %s', async (_label, data, status) => {
    const { director, stage } = await pair()
    const closed = once(director, 'close')
    const peer = once(stage, 'close')
    director.send(data)
    expect((await closed)[0]).toBe(status)
    await peer
  })
})
