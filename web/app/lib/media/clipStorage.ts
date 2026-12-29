/** Where whole clips are kept. Every method may fail; the caller then plays from the network. */
export interface ClipStorage {
  /** Addresses that are stored now. */
  list(): Promise<string[]>
  get(url: string): Promise<Blob | null>
  /** Makes room first. False when the clip does not fit; it throws when the device refuses it. */
  put(url: string, clip: Blob, inUse: ReadonlySet<string>): Promise<string[] | false>
  /** The largest clip that is ever kept. */
  capacity?(): Promise<number>
  clear(): Promise<void>
}

export interface StoredClip {
  url: string
  bytes: number
  usedAt: number
}

/** Least recently used first, until the new clip fits. Null when it never will. */
export function clipsToDrop(
  stored: StoredClip[],
  wanted: number,
  cap: number,
  inUse: ReadonlySet<string>,
): string[] | null {
  if (wanted > cap) return null
  let total = stored.reduce((sum, clip) => sum + clip.bytes, 0)
  const dropped: string[] = []
  for (const clip of stored.toSorted((left, right) => left.usedAt - right.usedAt)) {
    if (total + wanted <= cap) break
    if (inUse.has(clip.url)) continue
    dropped.push(clip.url)
    total -= clip.bytes
  }
  return total + wanted <= cap ? dropped : null
}

const MB = 1_000_000
const CACHE = 'vollyai-clips-v1'
const INDEX = 'vollyai-clip-index'
const MEMORY_CAP = 60 * MB

export async function clipCapBytes() {
  // A tablet without a mouse has less room and shares it with everything else on it.
  const touchOnly = typeof matchMedia === 'function' && !matchMedia('(any-pointer: fine)').matches
  const cap = (touchOnly ? 150 : 600) * MB
  try {
    const quota = (await navigator.storage.estimate()).quota
    return quota ? Math.min(cap, quota / 2) : cap
  } catch {
    return cap
  }
}

/** Used in private windows and on plain http, where the browser has no Cache Storage. */
export function createMemoryClips(cap = MEMORY_CAP, now: () => number = Date.now): ClipStorage {
  const clips = new Map<string, { blob: Blob; usedAt: number }>()
  return {
    list: async () => [...clips.keys()],
    capacity: async () => cap,
    async get(url) {
      const clip = clips.get(url)
      if (clip) clip.usedAt = now()
      return clip?.blob ?? null
    },
    async put(url, blob, inUse) {
      const stored = [...clips].map(([key, clip]) => ({
        url: key,
        bytes: clip.blob.size,
        usedAt: clip.usedAt,
      }))
      const dropped = clipsToDrop(stored, blob.size, cap, inUse)
      if (!dropped) return false
      for (const key of dropped) clips.delete(key)
      clips.set(url, { blob, usedAt: now() })
      return dropped
    },
    async clear() {
      clips.clear()
    },
  }
}

type ClipIndex = Record<string, [bytes: number, usedAt: number]>

/** Cache Storage is shared by the desk and the big screen, so each clip is fetched once for both. */
export function createCacheClips(
  options: {
    caches?: Pick<CacheStorage, 'open' | 'delete'>
    index?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
    cap?: () => Promise<number>
    now?: () => number
  } = {},
): ClipStorage {
  const cacheStorage = options.caches ?? caches
  const index = options.index ?? localStorage
  const cap = options.cap ?? clipCapBytes
  const now = options.now ?? Date.now
  const open = () => cacheStorage.open(CACHE)

  function readIndex(): ClipIndex {
    try {
      return (JSON.parse(index.getItem(INDEX) ?? '{}') as ClipIndex | null) ?? {}
    } catch {
      return {}
    }
  }
  function changeIndex(change: (value: ClipIndex) => void) {
    // Read again each time: the other window writes here too.
    const value = readIndex()
    change(value)
    try {
      index.setItem(INDEX, JSON.stringify(value))
    } catch {
      /* The order of removal is then less exact. */
    }
  }
  const pathOf = (request: Request) => {
    const url = new URL(request.url)
    return url.pathname + url.search
  }

  async function stored(cache: Cache): Promise<StoredClip[]> {
    const known = readIndex()
    return Promise.all(
      (await cache.keys()).map(async request => {
        const url = pathOf(request)
        const entry = known[url]
        if (entry) return { url, bytes: entry[0], usedAt: entry[1] }
        const response = await cache.match(request)
        return { url, bytes: Number(response?.headers.get('content-length')) || 0, usedAt: 0 }
      }),
    )
  }

  async function drop(cache: Cache, urls: string[]) {
    await Promise.all(urls.map(url => cache.delete(url)))
    changeIndex(value => {
      for (const url of urls) delete value[url]
    })
  }

  // Two windows that make room at the same time would both count on it.
  const alone = <T>(work: () => Promise<T>): Promise<T> =>
    typeof navigator !== 'undefined' && navigator.locks
      ? (navigator.locks.request(CACHE, work) as Promise<T>)
      : work()

  return {
    capacity: cap,
    async list() {
      return (await (await open()).keys()).map(pathOf)
    },
    async get(url) {
      const response = await (await open()).match(url)
      if (!response) return null
      const blob = await response.blob()
      changeIndex(value => {
        value[url] = [blob.size, now()]
      })
      return blob
    },
    put: (url, blob, inUse) =>
      alone(async () => {
        const cache = await open()
        const clips = (await stored(cache)).filter(clip => clip.url !== url)
        const dropped = clipsToDrop(clips, blob.size, await cap(), inUse)
        if (!dropped) return false
        await drop(cache, dropped)
        const write = () =>
          cache.put(
            url,
            new Response(blob, {
              headers: { 'content-length': String(blob.size), 'content-type': 'video/mp4' },
            }),
          )
        try {
          await write()
        } catch (cause) {
          // The browser gives less than it promised: free as much again and try once more.
          const left = clips.filter(clip => !dropped.includes(clip.url))
          const total = left.reduce((sum, clip) => sum + clip.bytes, 0)
          const more = clipsToDrop(left, blob.size, Math.max(blob.size, total), inUse)
          if (!more?.length) throw cause
          await drop(cache, more)
          dropped.push(...more)
          await write()
        }
        changeIndex(value => {
          value[url] = [blob.size, now()]
        })
        return dropped
      }),
    async clear() {
      index.removeItem(INDEX)
      await cacheStorage.delete(CACHE)
    },
  }
}
