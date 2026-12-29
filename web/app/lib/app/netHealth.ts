import { realtimeReconnectDelay } from './realtimeReconnect'

export type NetLevel = 'good' | 'slow' | 'bad' | 'offline'
export type NetSocketState = 'open' | 'connecting' | 'closed'
export type NetRecovery = 'online' | 'answer' | 'socket'

export interface NetSnapshot {
  online: boolean
  socket: NetSocketState
  /** Median of the last pongs. */
  rttMs: number | null
  /** Measured from real downloads; null when nothing large was loaded lately. */
  downKbps: number | null
  /** When the server last confirmed the match data on this page. */
  dataAt: number | null
  /** Requests in a row that got no answer. */
  failures: number
}

const PONG_SAMPLES = 5
const RATE_SAMPLES = 5
const RATE_KEEP_MS = 120_000
const OFFLINE_FAILURES = 3
const STALE_WITHOUT_SOCKET_MS = 45_000

/** 1, 2, 4, 8, then every 15 seconds, spread a little so that screens do not retry together. */
export function retryDelay(failures: number, random?: () => number) {
  return realtimeReconnectDelay(Math.max(0, failures - 1), {
    baseDelayMs: 1_000,
    maxDelayMs: 15_000,
    ...(random ? { random } : {}),
  })
}

export function netLevel(value: NetSnapshot, now: number): NetLevel {
  if (!value.online || value.failures >= OFFLINE_FAILURES) return 'offline'
  if (
    value.failures === 2 ||
    (value.rttMs !== null && value.rttMs >= 500) ||
    (value.downKbps !== null && value.downKbps < 1_500)
  )
    return 'bad'
  // Without the socket the page still asks by itself, so it only counts once the data gets old.
  const quiet =
    value.socket !== 'open' && value.dataAt !== null && now - value.dataAt > STALE_WITHOUT_SOCKET_MS
  if (
    quiet ||
    value.failures === 1 ||
    (value.rttMs !== null && value.rttMs >= 150) ||
    (value.downKbps !== null && value.downKbps < 8_000)
  )
    return 'slow'
  return 'good'
}

function median(values: number[]) {
  if (!values.length) return null
  return values.toSorted((left, right) => left - right)[Math.floor((values.length - 1) / 2)]!
}

/** Collects what the page's own traffic shows about the line. It never sends a test download. */
export function createNetHealth(now: () => number = Date.now) {
  let online = true
  let socket: NetSocketState = 'connecting'
  let droppedBefore = false
  let pongs: number[] = []
  let rates: { kbps: number; at: number }[] = []
  let dataAt: number | null = null
  let failures = 0
  const listeners = new Set<() => void>()
  const recoveries = new Set<(reason: NetRecovery) => void>()

  const changed = () => {
    for (const listener of listeners) listener()
  }
  const recovered = (reason: NetRecovery) => {
    for (const listener of [...recoveries]) listener(reason)
  }

  return {
    snapshot(): NetSnapshot {
      const recent = rates.filter(rate => now() - rate.at < RATE_KEEP_MS)
      return {
        online,
        socket,
        rttMs: median(pongs),
        downKbps: median(recent.map(rate => rate.kbps)),
        dataAt,
        failures,
      }
    },
    noteOnline(value: boolean) {
      if (online === value) return
      online = value
      changed()
      if (value) recovered('online')
    },
    noteSocket(value: NetSocketState) {
      if (socket === value) return
      socket = value
      if (value !== 'open') pongs = []
      if (value === 'closed') droppedBefore = true
      changed()
      // Pushes sent while the socket was down are lost, so the readers have to ask again.
      if (value === 'open' && droppedBefore) {
        droppedBefore = false
        recovered('socket')
      }
    },
    notePong(rttMs: number) {
      pongs = [...pongs, Math.max(0, Math.round(rttMs))].slice(-PONG_SAMPLES)
      changed()
    },
    /** `wireBytes` are compressed bytes, `ms` the time from the first to the last byte. */
    noteTransfer(wireBytes: number, ms: number) {
      // A small quick answer says nothing about the line; it is over before TCP gets going.
      if (ms <= 0 || wireBytes < 30_000 || (wireBytes < 200_000 && ms < 800)) return
      rates = [...rates, { kbps: Math.round((wireBytes * 8) / ms), at: now() }].slice(-RATE_SAMPLES)
      changed()
    },
    noteAnswer() {
      if (!failures) return
      failures = 0
      changed()
      recovered('answer')
    },
    noteFailure() {
      failures += 1
      changed()
    },
    noteData(at = now()) {
      dataAt = at
      changed()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    onRecover(listener: (reason: NetRecovery) => void) {
      recoveries.add(listener)
      return () => void recoveries.delete(listener)
    },
  }
}

export type NetHealth = ReturnType<typeof createNetHealth>
export const netHealth = createNetHealth()

/** Clips are measured by the clip store, which knows when two of them share the line. */
const measuredElsewhere = (name: string) => /\/clip\?/.test(name)

if (typeof window !== 'undefined') {
  netHealth.noteOnline(navigator.onLine !== false)
  window.addEventListener('online', () => netHealth.noteOnline(true))
  window.addEventListener('offline', () => netHealth.noteOnline(false))
  if (typeof PerformanceObserver !== 'undefined')
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
          // A player loads only as fast as it plays, and a cached file never used the line.
          if (/^(video|audio)$/.test(entry.initiatorType) || !entry.transferSize) continue
          if (measuredElsewhere(entry.name) || !entry.responseStart) continue
          netHealth.noteTransfer(entry.encodedBodySize, entry.responseEnd - entry.responseStart)
        }
      }).observe({ type: 'resource' })
    } catch {
      /* Without it only clips are measured. */
    }
}
