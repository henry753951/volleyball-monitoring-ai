import { ref, shallowRef, type Ref } from 'vue'
import { netHealth, type NetHealth } from './netHealth'

export interface PollContext {
  /** The shortest interval any reader asked for. */
  wantedMs: number
  lastMs: number
  failures: number
  visible: boolean
}

export interface SharedResourceOptions<T> {
  /** Must return the same object when the answer has not changed; readers then stay asleep. */
  load: () => Promise<T | null>
  /** Milliseconds from the end of one request to the next; null = do not ask by itself. */
  pollDelay: (context: PollContext) => number | null
  /** A refresh asked for during a request: join that request, or ask once more after it. */
  joinRefresh: boolean
  readableError: (cause: unknown) => Error
  /** Last answer from an earlier visit. Shown only when it arrives before the server does. */
  restore?: () => Promise<{ value: T; at: number } | null>
  /** `changed` is false when the server confirmed what is already here. */
  onAnswer?: (value: T | null, at: number, changed: boolean, first: boolean) => void
  health?: Pick<NetHealth, 'noteData' | 'onRecover'>
}

export interface SharedResource<T> {
  data: Readonly<Ref<T | null>>
  pending: Readonly<Ref<boolean>>
  /** A refresh that a person can see: the first one, or one they asked for. */
  refreshing: Readonly<Ref<boolean>>
  error: Readonly<Ref<Error | null>>
  /** When the server last confirmed the data. */
  lastUpdatedAt: Readonly<Ref<Date | null>>
  readonly readers: number
  refresh(): Promise<void>
  /** The server said that something changed. */
  invalidate(): void
  /** Something related changed: ask earlier than planned. */
  nudge(minimumGapMs: number): void
  /** `intervalMs` 0 reads once and never polls. Returns the function to leave. */
  subscribe(intervalMs: number): () => void
  /** Drops the data; pages that are open load it again. */
  forget(): void
  dispose(): void
}

const INVALIDATION_DELAY_MS = 40
/** Two pages that open one after the other do not ask twice. */
const FRESH_MS = 1_500

/**
 * One question to the server, shared by every reader in this tab: known data at once, one request
 * at a time, and one timer that starts when the last answer is in.
 */
export function createSharedResource<T>(options: SharedResourceOptions<T>): SharedResource<T> {
  const health = options.health ?? netHealth
  const data = shallowRef<T | null>(null)
  const pending = ref(true)
  const refreshing = ref(false)
  const error = shallowRef<Error | null>(null)
  const lastUpdatedAt = ref<Date | null>(null)
  const readers = new Map<symbol, number>()

  let running: Promise<void> | null = null
  let again = false
  let foreground = false
  let failures = 0
  let lastMs = 0
  let finishedAt = 0
  let nudgeMs: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let invalidation: ReturnType<typeof setTimeout> | undefined
  let stopRecovery: (() => void) | null = null
  let restored = false
  let answered = false
  let disposed = false
  let owner = 0

  const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
  const age = () => (lastUpdatedAt.value ? Date.now() - lastUpdatedAt.value.getTime() : Infinity)

  function accept(value: T | null, at: number) {
    const first = !answered
    const changed = data.value !== value
    answered = true
    failures = 0
    data.value = value
    if (error.value) error.value = null
    lastUpdatedAt.value = new Date(at)
    health.noteData(at)
    options.onAnswer?.(value, at, changed, first)
  }

  async function run() {
    clearTimeout(timer)
    try {
      do {
        again = false
        nudgeMs = null
        refreshing.value = foreground
        foreground = false
        const startedAt = Date.now()
        const asker = owner
        try {
          const value = await options.load()
          if (disposed) return
          if (asker !== owner) continue
          accept(value, Date.now())
        } catch (cause) {
          if (disposed) return
          failures += 1
          const next = options.readableError(cause)
          if (error.value?.message !== next.message) error.value = next
        }
        lastMs = Date.now() - startedAt
        // Shown after the first answer, even when a newer one is already wanted.
        pending.value = false
      } while (again)
    } finally {
      finishedAt = Date.now()
      running = null
      refreshing.value = false
      if (!disposed) schedule()
    }
  }

  function start(seen: boolean) {
    if (seen) foreground = true
    if (running) {
      if (seen) refreshing.value = true
      return running
    }
    running = run()
    return running
  }

  function schedule() {
    clearTimeout(timer)
    if (running || disposed || !readers.size) return
    const intervals = [...readers.values()].filter(interval => interval > 0)
    // A reader that asked only once still gets its answer after a failure.
    if (!intervals.length && !failures) return
    let delay = options.pollDelay({
      wantedMs: intervals.length ? Math.min(...intervals) : 0,
      lastMs,
      failures,
      visible: visible(),
    })
    if (delay === null) return
    if (nudgeMs !== null) delay = Math.min(delay, nudgeMs)
    timer = setTimeout(() => void start(false), Math.max(0, finishedAt + delay - Date.now()))
  }

  function refresh() {
    if (running && !options.joinRefresh) again = true
    return start(true)
  }

  /** The server said that something changed; the running answer may be older than that. */
  function invalidate() {
    if (!readers.size) {
      lastUpdatedAt.value = null
      return
    }
    clearTimeout(invalidation)
    invalidation = setTimeout(() => {
      if (running) again = true
      else void start(false)
    }, INVALIDATION_DELAY_MS)
  }

  /** Something related changed: ask earlier than planned, but leave the line a pause. */
  function nudge(minimumGapMs: number) {
    nudgeMs = Math.max(minimumGapMs, 3 * lastMs)
    if (!running) schedule()
  }

  function onVisibility() {
    if (visible() && age() > FRESH_MS && !running && [...readers.values()].some(ms => ms > 0))
      void start(false)
    else schedule()
  }

  function open() {
    stopRecovery = health.onRecover(reason => {
      if (running) {
        if (reason === 'socket') again = true
        return
      }
      if (failures || reason === 'socket') void start(false)
    })
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    if (lastUpdatedAt.value) health.noteData(lastUpdatedAt.value.getTime())
  }
  function close() {
    stopRecovery?.()
    stopRecovery = null
    clearTimeout(timer)
    clearTimeout(invalidation)
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', onVisibility)
  }

  async function restore() {
    if (restored || !options.restore) return
    restored = true
    const stored = await options.restore().catch(() => null)
    if (!stored || answered || disposed || data.value !== null) return
    data.value = stored.value
    lastUpdatedAt.value = new Date(stored.at)
    pending.value = false
    health.noteData(stored.at)
  }

  return {
    data,
    pending,
    refreshing,
    error,
    lastUpdatedAt,
    refresh,
    invalidate,
    nudge,
    get readers() {
      return readers.size
    },
    subscribe(intervalMs: number) {
      const id = Symbol('reader')
      readers.set(id, intervalMs)
      if (readers.size === 1) open()
      if (!answered) void restore()
      if (running || age() > FRESH_MS) void start(data.value === null)
      else schedule()
      return () => {
        if (!readers.delete(id)) return
        if (readers.size) schedule()
        else close()
      }
    },
    forget() {
      owner += 1
      restored = true
      answered = false
      data.value = null
      pending.value = true
      lastUpdatedAt.value = null
      if (running) again = true
      else if (readers.size) void start(true)
    },
    dispose() {
      disposed = true
      readers.clear()
      close()
    },
  }
}
