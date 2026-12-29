import { reactive, readonly, shallowReactive } from 'vue'
import { createMemoryClips, type ClipStorage } from './clipStorage'
import { netHealth, retryDelay, type NetHealth } from '../app/netHealth'
import { requestBytes } from '../app/netRequest'

export type ClipPriority = 'air' | 'next' | 'soon'
export type ClipState = 'idle' | 'loading' | 'ready' | 'failed'

export interface ClipStatus {
  state: ClipState
  /** 0 to 1. */
  progress: number
}

interface ClipJob {
  url: string
  rank: number
  order: number
  running: boolean
  controller: AbortController | null
  /** Kept when the line breaks; the next request asks only for the rest. */
  pieces: Uint8Array[]
  received: number
  total: number | null
  etag: string | null
  failures: number
  /** The server answered with an error, so a line that comes back proves nothing about this clip. */
  refused: boolean
  retryAt: number
}

const RANK: Record<ClipPriority, number> = { air: 0, next: 1, soon: 2 }
const MAX_FAILURES = 6
const MAX_WAITING = 40
/** Pieces of clips that wait to go on. More of them would only take memory from the picture. */
const MOST_PAUSED_BYTES = 40_000_000
/** Above 8 Mbps two downloads at once still leave room for the picture that is playing. */
const TWO_AT_ONCE_BPS = 1_000_000
const RATE_WINDOW_MS = 1_000
/** A leaving player may still need its picture for the length of a transition. */
const REVOKE_AFTER_MS = 10_000
/** The live picture gets the line this long at most, or a clip would never arrive on a weak one. */
const LIVE_FIRST_MS = 12_000

/** Only an address that names one finished clip never changes its content. */
export function isStorableClip(url: string) {
  return /^\/api\/v1\/.+\/clip\?(.*&)?clipJobId=[^&]+/.test(url)
}

/** The answer says that this clip will not come, however often it is asked for. */
class ClipRefused extends Error {}
/** The line works, but the server cannot read this clip now. */
class ServerError extends Error {}

export interface ClipStoreOptions {
  storage: ClipStorage
  fetchImpl?: typeof fetch
  health?: Pick<NetHealth, 'noteTransfer' | 'noteAnswer' | 'noteFailure' | 'onRecover'>
  /** Runs one download per clip in all windows. */
  lock?: (url: string, signal: AbortSignal, work: () => Promise<void>) => Promise<void>
  saver?: () => boolean
  online?: () => boolean
  /** Tells the other windows. */
  announce?: (message: ClipAnnouncement) => void
}

export type ClipAnnouncement =
  | { type: 'stored'; url: string; dropped: string[] }
  | { type: 'progress'; url: string; progress: number }
  | { type: 'cleared' }

export function createClipStore(options: ClipStoreOptions) {
  const health = options.health ?? netHealth
  const saver = options.saver ?? (() => false)
  const online = options.online ?? (() => true)
  const lock = options.lock ?? ((_url, _signal, work) => work())
  const jobs = new Map<string, ClipJob>()
  const stored = new Set<string>()
  const statuses = shallowReactive(new Map<string, ClipStatus>())
  const queue = reactive({ loading: 0, ready: 0, waiting: 0, bytesPerSecond: 0 })
  const objectUrls = new Map<
    string,
    { href: string; users: number; timer?: ReturnType<typeof setTimeout> }
  >()
  /** Clips that play straight from the network and need the line for themselves. */
  const streaming = new Map<string, number>()
  const finished = new Map<string, Set<() => void>>()
  let order = 0
  let wake: ReturnType<typeof setTimeout> | undefined
  let rateBytes = 0
  let rateSince = 0
  let generation = 0
  let listed = false
  /** The live picture on air is short of data. */
  let liveShort = false
  let liveTimer: ReturnType<typeof setTimeout> | undefined
  let liveRestUntil = 0

  /** Takes the clips once the device refused to store one: loading it again would not help. */
  const memory = createMemoryClips()
  let deviceRefuses = false

  const listing = options.storage
    .list()
    .then(urls => {
      for (const url of urls) {
        stored.add(url)
        setStatus(url, 'ready', 1)
      }
    })
    .catch(() => undefined)
    .finally(() => {
      listed = true
      count()
    })
  health.onRecover(reason => {
    for (const job of jobs.values()) {
      job.retryAt = 0
      // Every good answer to another question comes here; with a new count each time, a broken clip
      // would be asked for without end.
      if (!job.refused || reason !== 'answer') job.failures = 0
    }
    pump()
  })

  const read = async (url: string) =>
    (await options.storage.get(url).catch(() => null)) ?? memory.get(url)

  /** Stores the clip and returns what had to go for it. */
  async function keep(url: string, clip: Blob) {
    const inUse = new Set([...objectUrls].filter(([, item]) => item.users).map(([key]) => key))
    if (!deviceRefuses)
      try {
        return await options.storage.put(url, clip, inUse)
      } catch {
        deviceRefuses = true
      }
    return memory.put(url, clip, inUse)
  }

  function count() {
    const values = [...jobs.values()]
    queue.loading = values.filter(job => job.running).length
    queue.waiting = values.length - queue.loading
    queue.ready = stored.size
    if (!queue.loading) rateSince = rateBytes = 0
  }

  function setStatus(url: string, state: ClipState, progress: number) {
    const old = statuses.get(url)
    // Whole percents: a list of clips must not draw again for every piece that arrives.
    if (old?.state === state && Math.floor(old.progress * 100) === Math.floor(progress * 100))
      return
    statuses.set(url, { state, progress })
  }

  function measure(bytes: number, last = false) {
    const now = Date.now()
    if (!rateSince) {
      // The first piece opens the window; how long it took to come is not known.
      rateSince = now
      return
    }
    rateBytes += bytes
    const elapsed = now - rateSince
    if (elapsed < (last ? 100 : RATE_WINDOW_MS)) return
    const rate = (rateBytes * 1_000) / elapsed
    queue.bytesPerSecond = Math.round(
      queue.bytesPerSecond ? (queue.bytesPerSecond + rate) / 2 : rate,
    )
    health.noteTransfer(rateBytes, elapsed)
    rateSince = now
    rateBytes = 0
  }

  function settle(url: string) {
    for (const done of finished.get(url) ?? []) done()
    finished.delete(url)
  }

  function next(now: number) {
    const waiting = [...jobs.values()].filter(job => !job.running && job.retryAt <= now)
    // One that only waits for its next try must not keep the others away.
    const wantsAir = [...jobs.values()].some(
      job => job.rank === RANK.air && (job.running || job.retryAt <= now),
    )
    return waiting
      .filter(
        job =>
          (job.rank === RANK.air || (!wantsAir && !liveShort)) &&
          (job.rank !== RANK.soon || (!saver() && !streaming.size)),
      )
      .toSorted((left, right) => left.rank - right.rank || left.order - right.order)[0]
  }

  function pump() {
    clearTimeout(wake)
    if (!online()) return count()
    for (;;) {
      const job = next(Date.now())
      if (!job) break
      const running = [...jobs.values()].filter(item => item.running)
      const slots = queue.bytesPerSecond > TWO_AT_ONCE_BPS ? 2 : 1
      if (running.length >= slots) {
        const last = running.toSorted((left, right) => right.rank - left.rank)[0]!
        if (last.rank <= job.rank) break
        // Its pieces stay, so it goes on later from where it was.
        pause(last)
        continue
      }
      void run(job)
    }
    const waits = [...jobs.values()]
      .filter(job => !job.running && job.retryAt > Date.now())
      .map(job => job.retryAt)
    if (waits.length) wake = setTimeout(pump, Math.max(50, Math.min(...waits) - Date.now()))
    count()
  }

  function pause(job: ClipJob) {
    job.running = false
    job.controller?.abort()
    job.controller = null
    const paused = [...jobs.values()]
      .filter(item => !item.running && item.received)
      .toSorted((left, right) => left.rank - right.rank || left.order - right.order)
    let bytes = 0
    for (const item of paused) {
      bytes += item.received
      if (bytes <= MOST_PAUSED_BYTES) continue
      bytes -= item.received
      item.pieces = []
      item.received = 0
    }
  }

  async function run(job: ClipJob) {
    const controller = new AbortController()
    job.running = true
    job.controller = controller
    const { url } = job
    setStatus(url, 'loading', statuses.get(url)?.progress ?? 0)
    // Another run of the same clip may have started after this one was stopped.
    const current = () => job.controller === controller && jobs.get(url) === job
    try {
      await lock(url, controller.signal, async () => {
        if (!current()) return
        // While this window waited, the other one may have stored it.
        if (!stored.has(url) && !(await read(url))) await download(job, controller, current)
      })
      if (!current()) return
      stored.add(url)
      jobs.delete(url)
      setStatus(url, 'ready', 1)
      settle(url)
    } catch (cause) {
      if (!current()) return
      job.running = false
      job.controller = null
      job.failures += 1
      job.refused = cause instanceof ServerError
      if (cause instanceof ClipRefused || job.failures >= MAX_FAILURES) {
        jobs.delete(url)
        setStatus(url, 'failed', 0)
        settle(url)
      } else job.retryAt = Date.now() + retryDelay(job.failures)
    } finally {
      if (job.controller === controller) {
        job.running = false
        job.controller = null
      }
      pump()
    }
  }

  async function download(job: ClipJob, controller: AbortController, current: () => boolean) {
    const { url } = job
    const startedAt = generation
    const place = deviceRefuses ? memory : options.storage
    const room = (await place.capacity?.().catch(() => null)) ?? Infinity
    if (!current()) return
    const headers: Record<string, string> = {}
    if (job.received) headers.Range = `bytes=${job.received}-`
    const restart = () => {
      job.pieces = []
      job.received = 0
    }
    await requestBytes(
      url,
      // The clip goes to our own store; a second copy in the browser's cache would only take room.
      { cache: 'no-store', credentials: 'include', headers, signal: controller.signal },
      {
        health,
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
        onResponse(response) {
          if (response.status === 416) {
            restart()
            throw new Error('range')
          }
          if (!response.ok) {
            const refused =
              response.status >= 400 &&
              response.status < 500 &&
              ![408, 429].includes(response.status)
            throw refused ? new ClipRefused() : new ServerError(String(response.status))
          }
          // The small film is not made yet and the large one came: that one must not stay for it.
          if (response.headers.get('cache-control')?.includes('no-cache')) throw new ClipRefused()
          const etag = response.headers.get('etag')
          const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(response.headers.get('content-range') ?? '')
          if (job.received && response.status === 206) {
            if (Number(range?.[1]) !== job.received || etag !== job.etag) {
              restart()
              throw new Error('other clip')
            }
          } else {
            restart()
            job.total = Number(response.headers.get('content-length')) || null
          }
          // It would be thrown away once it is here; it plays from its address instead.
          if (job.total && job.total > room) throw new ClipRefused()
          job.etag = etag
        },
        onPiece(piece) {
          if (!current()) return
          job.pieces.push(piece)
          job.received += piece.byteLength
          // A line that breaks often but moves on is not a failed clip.
          job.failures = 0
          measure(piece.byteLength)
          if (!job.total) return
          const before = statuses.get(url)?.progress ?? 0
          const progress = Math.min(0.99, job.received / job.total)
          setStatus(url, 'loading', progress)
          if (statuses.get(url)?.progress !== before)
            options.announce?.({ type: 'progress', url, progress })
        },
      },
    )
    measure(0, true)
    if (job.total && job.received !== job.total) throw new Error('incomplete')
    const clip = new Blob(job.pieces as BlobPart[], { type: 'video/mp4' })
    job.pieces = []
    job.received = 0
    if (startedAt !== generation) throw new ClipRefused()
    const dropped = await keep(url, clip)
    if (!dropped) throw new ClipRefused()
    if (startedAt !== generation) {
      await Promise.all([options.storage.clear(), memory.clear()])
      throw new ClipRefused()
    }
    forget(dropped)
    // The other windows cannot reach the memory of this one.
    if (!deviceRefuses) options.announce?.({ type: 'stored', url, dropped })
  }

  function forget(urls: string[]) {
    for (const url of urls) {
      stored.delete(url)
      if (!jobs.has(url)) statuses.delete(url)
    }
  }

  function prefetch(urls: string[], priority: ClipPriority) {
    const rank = RANK[priority]
    // The latest wish comes first within its rank; its own order is kept.
    order -= urls.length + 1
    const base = order
    urls.forEach((url, index) => {
      if (!isStorableClip(url)) return
      // Says so at once: a big screen waits for this before it goes on air.
      if (stored.has(url)) return setStatus(url, 'ready', 1)
      const job = jobs.get(url)
      if (job) {
        job.rank = Math.min(job.rank, rank)
        job.order = base + index
        if (rank === RANK.air) job.retryAt = 0
        return
      }
      jobs.set(url, {
        url,
        rank,
        order: base + index,
        running: false,
        controller: null,
        pieces: [],
        received: 0,
        total: null,
        etag: null,
        failures: 0,
        refused: false,
        retryAt: 0,
      })
      setStatus(url, 'loading', 0)
    })
    const waiting = [...jobs.values()]
      .filter(job => !job.running)
      .toSorted((left, right) => left.rank - right.rank || left.order - right.order)
    for (const job of waiting.slice(MAX_WAITING)) remove(job)
    // The list of what is stored comes first, or known clips would be loaded again.
    if (listed) pump()
    else void listing.then(startListed)
  }

  /** Nobody waits for this clip any more: it may still come, but behind the others. */
  function demote(url: string) {
    const job = jobs.get(url)
    if (!job) return
    job.rank = RANK.soon
    pump()
  }

  /**
   * The live picture on air is short of data: everything that can wait stops. After a while the
   * clips get their turn, because on a weak line the live picture is always short.
   */
  function yieldToLive(short: boolean) {
    if (short === liveShort || (short && Date.now() < liveRestUntil)) return
    liveShort = short
    clearTimeout(liveTimer)
    if (short) {
      for (const job of jobs.values()) if (job.running && job.rank !== RANK.air) pause(job)
      liveTimer = setTimeout(() => {
        liveRestUntil = Date.now() + LIVE_FIRST_MS
        yieldToLive(false)
      }, LIVE_FIRST_MS)
    }
    pump()
  }

  function startListed() {
    for (const url of stored) {
      const job = jobs.get(url)
      if (!job || job.running) continue
      jobs.delete(url)
      setStatus(url, 'ready', 1)
      settle(url)
    }
    pump()
  }

  function remove(job: ClipJob) {
    pause(job)
    jobs.delete(job.url)
    statuses.delete(job.url)
    settle(job.url)
  }

  /** A download that is still running must not bring anything back. */
  function empty() {
    generation += 1
    for (const job of jobs.values()) remove(job)
    forget([...stored])
    count()
    return memory.clear()
  }

  /** An address from the device, or null when the clip is not here. Give it back with `release`. */
  async function acquire(url: string): Promise<string | null> {
    if (!listed) await listing
    if (!stored.has(url)) return null
    const known = objectUrls.get(url)
    if (known) {
      clearTimeout(known.timer)
      known.users += 1
      return known.href
    }
    const clip = await read(url)
    if (!clip?.size) {
      forget([url])
      count()
      return null
    }
    const meanwhile = objectUrls.get(url)
    if (meanwhile) {
      clearTimeout(meanwhile.timer)
      meanwhile.users += 1
      return meanwhile.href
    }
    const href = URL.createObjectURL(clip)
    objectUrls.set(url, { href, users: 1 })
    return href
  }

  function release(url: string) {
    const item = objectUrls.get(url)
    if (!item) return
    item.users -= 1
    if (item.users > 0) return
    clearTimeout(item.timer)
    item.timer = setTimeout(() => {
      URL.revokeObjectURL(item.href)
      objectUrls.delete(url)
    }, REVOKE_AFTER_MS)
  }

  return {
    queue: readonly(queue),
    status: (url: string): ClipStatus => statuses.get(url) ?? { state: 'idle', progress: 0 },
    /** False only when it is certain that asking `acquire` is useless. */
    mayHave: (url: string) => !listed || stored.has(url),
    prefetch,
    demote,
    yieldToLive,
    acquire,
    release,
    pump,
    /** Milliseconds until a running download is complete, if that can be told. */
    remainingMs(url: string) {
      const job = jobs.get(url)
      if (!job?.running || !job.total || !queue.bytesPerSecond) return Infinity
      return ((job.total - job.received) * 1_000) / queue.bytesPerSecond
    },
    /** Resolves when the clip is stored or given up. */
    finished(url: string) {
      if (!jobs.has(url)) return Promise.resolve()
      return new Promise<void>(resolve => {
        const waiting = finished.get(url) ?? new Set()
        waiting.add(resolve)
        finished.set(url, waiting)
      })
    },
    /** This clip now plays from the network; a second download of it would only slow it down. */
    stream(url: string) {
      streaming.set(url, (streaming.get(url) ?? 0) + 1)
      const job = jobs.get(url)
      if (job) remove(job)
      pump()
      return () => {
        const users = (streaming.get(url) ?? 1) - 1
        if (users > 0) streaming.set(url, users)
        else streaming.delete(url)
        pump()
      }
    },
    /** News from another window. */
    hear(message: ClipAnnouncement) {
      if (message.type === 'progress') {
        const job = jobs.get(message.url)
        if (job && !job.received) setStatus(message.url, 'loading', message.progress)
      } else if (message.type === 'stored') {
        forget(message.dropped)
        stored.add(message.url)
        const job = jobs.get(message.url)
        if (job && !job.running) jobs.delete(message.url)
        if (!job?.running) {
          setStatus(message.url, 'ready', 1)
          settle(message.url)
        }
        pump()
      } else void empty()
    },
    async clear() {
      await Promise.all([empty(), options.storage.clear().catch(() => undefined)])
      options.announce?.({ type: 'cleared' })
    },
  }
}

export type ClipStore = ReturnType<typeof createClipStore>
