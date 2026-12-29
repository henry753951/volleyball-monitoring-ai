import { netHealth, retryDelay, type NetHealth } from '../app/netHealth'

export type CoachSocketState = 'connecting' | 'online' | 'offline'

const PING_MS = 5_000
/** Two pongs missed. A Wi-Fi that swallows packets never closes a socket by itself. */
const SILENT_MS = 11_000
/** Refused by the server (no session): asking every second changes nothing. */
const REFUSED = 1008

export interface CoachSocketOptions {
  url: () => string
  onMessage: (value: { type?: string; match_id?: string }) => void
  onState: (state: CoachSocketState, latencyMs: number | null) => void
  createSocket?: (url: string) => WebSocket
  health?: Pick<NetHealth, 'noteSocket' | 'notePong' | 'onRecover'>
}

/** One connection for the whole tab, open while at least one part of the page needs it. */
export function createCoachSocket(options: CoachSocketOptions) {
  const health = options.health ?? netHealth
  const createSocket = options.createSocket ?? (url => new WebSocket(url))
  let users = 0
  let socket: WebSocket | null = null
  let attempts = 0
  let heardAt = 0
  let tickedAt = 0
  let ping: ReturnType<typeof setInterval> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopRecovery: (() => void) | undefined

  function drop(code?: number) {
    const old = socket
    socket = null
    clearInterval(ping)
    // On a dead line the browser reports the close only much later, so nobody waits for it.
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null
      try {
        old.close()
      } catch {
        /* Already gone. */
      }
    }
    if (!users) return
    options.onState('offline', null)
    health.noteSocket('closed')
    attempts = code === REFUSED ? Math.max(attempts + 1, 5) : attempts + 1
    clearTimeout(retry)
    retry = setTimeout(connect, retryDelay(attempts))
  }

  function sendPing() {
    if (socket?.readyState !== 1) return
    socket.send(JSON.stringify({ type: 'ping', client_time_ms: performance.now() }))
  }

  function connect() {
    clearTimeout(retry)
    if (socket || !users) return
    // While it retries, the badge stays on "offline" instead of flickering.
    if (!attempts) {
      options.onState('connecting', null)
      health.noteSocket('connecting')
    }
    let current: WebSocket
    try {
      current = createSocket(options.url())
    } catch {
      drop()
      return
    }
    socket = current
    heardAt = tickedAt = Date.now()
    current.onopen = () => {
      heardAt = tickedAt = Date.now()
      options.onState('online', null)
      health.noteSocket('open')
      sendPing()
    }
    current.onmessage = event => {
      heardAt = Date.now()
      attempts = 0
      try {
        const value = JSON.parse(String(event.data)) as {
          type?: string
          client_time_ms?: number
          match_id?: string
        }
        if (value.type === 'pong' && typeof value.client_time_ms === 'number') {
          const latency = Math.max(0, Math.round(performance.now() - value.client_time_ms))
          health.notePong(latency)
          options.onState('online', latency)
        } else options.onMessage(value)
      } catch {
        /* Not one of ours. */
      }
    }
    current.onclose = event => drop(event.code)
    current.onerror = () => drop()
    clearInterval(ping)
    ping = setInterval(() => {
      const now = Date.now()
      // The tablet slept: the silence was ours, so ask once before giving up.
      if (now - tickedAt > PING_MS * 2) heardAt = now - SILENT_MS + PING_MS
      tickedAt = now
      if (now - heardAt >= SILENT_MS) drop()
      else sendPing()
    }, PING_MS)
  }

  return {
    /** Returns the function that gives the connection back. */
    use() {
      users += 1
      if (users === 1) {
        attempts = 0
        stopRecovery = health.onRecover(reason => {
          if (reason === 'socket' || socket) return
          attempts = Math.min(attempts, 1)
          connect()
        })
        connect()
      }
      let used = true
      return () => {
        if (!used) return
        used = false
        users -= 1
        if (users) return
        stopRecovery?.()
        clearTimeout(retry)
        drop()
      }
    },
  }
}
