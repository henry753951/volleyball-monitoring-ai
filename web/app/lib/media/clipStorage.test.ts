import { Blob as NodeBlob } from 'node:buffer'
import { describe, expect, it, vi } from 'vitest'
import { clipsToDrop, createCacheClips, createMemoryClips } from './clipStorage'

const none = new Set<string>()
// jsdom's own Blob is not one that Response can read.
const clip = (size: number) => new NodeBlob([new Uint8Array(size)]) as unknown as Blob

describe('clipsToDrop', () => {
  const stored = [
    { url: 'new', bytes: 40, usedAt: 3 },
    { url: 'old', bytes: 40, usedAt: 1 },
    { url: 'middle', bytes: 20, usedAt: 2 },
  ]
  it('removes the least recently used clips, and only as many as needed', () => {
    expect(clipsToDrop(stored, 10, 110, none)).toEqual([])
    expect(clipsToDrop(stored, 20, 100, none)).toEqual(['old'])
    expect(clipsToDrop(stored, 60, 100, none)).toEqual(['old', 'middle'])
  })
  it('never removes a clip that is playing', () => {
    expect(clipsToDrop(stored, 20, 100, new Set(['old']))).toEqual(['middle'])
    expect(clipsToDrop(stored, 50, 100, new Set(['old', 'new']))).toBeNull()
  })
  it('refuses a clip that is larger than all the room', () => {
    expect(clipsToDrop([], 101, 100, none)).toBeNull()
  })
})

it('keeps memory clips under the cap', async () => {
  let now = 0
  const clips = createMemoryClips(100, () => ++now)
  await clips.put('/a', clip(50), none)
  await clips.put('/b', clip(50), none)
  await clips.get('/a')
  expect(await clips.put('/c', clip(50), none)).toEqual(['/b'])
  expect(await clips.list()).toEqual(['/a', '/c'])
  expect(await clips.put('/d', clip(500), none)).toBe(false)
})

/** The few parts of Cache Storage that are used, with a browser limit that can be set. */
function fakeCaches(limit = Infinity) {
  const entries = new Map<string, Response>()
  const sizes = new Map<string, number>()
  const absolute = (key: RequestInfo | URL) =>
    new URL(typeof key === 'string' ? key : key instanceof URL ? key.href : key.url, 'http://x')
      .href
  const cache = {
    keys: async () => [...entries.keys()].map(url => new Request(url)),
    match: async (key: RequestInfo) => entries.get(absolute(key))?.clone(),
    async put(key: RequestInfo, response: Response) {
      const size = Number(response.headers.get('content-length'))
      const total = [...sizes.values()].reduce((sum, value) => sum + value, 0)
      if (total + size > limit) throw new DOMException('full', 'QuotaExceededError')
      entries.set(absolute(key), response)
      sizes.set(absolute(key), size)
    },
    async delete(key: RequestInfo) {
      sizes.delete(absolute(key))
      return entries.delete(absolute(key))
    },
  } as unknown as Cache
  return {
    open: async () => cache,
    delete: async () => {
      entries.clear()
      sizes.clear()
      return true
    },
  }
}
function fakeIndex() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

describe('createCacheClips', () => {
  function storage(cap: number, limit?: number) {
    let now = 0
    return createCacheClips({
      caches: fakeCaches(limit) as unknown as CacheStorage,
      index: fakeIndex(),
      cap: async () => cap,
      now: () => ++now,
    })
  }
  it('stores, reads and removes the least recently used', async () => {
    const clips = storage(100)
    await clips.put('/clip?a=1', clip(40), none)
    await clips.put('/clip?a=2', clip(40), none)
    expect((await clips.get('/clip?a=1'))?.size).toBe(40)
    expect(await clips.put('/clip?a=3', clip(40), none)).toEqual(['/clip?a=2'])
    expect(await clips.list()).toEqual(['/clip?a=1', '/clip?a=3'])
    expect(await clips.get('/clip?a=2')).toBeNull()
    await clips.clear()
    expect(await clips.list()).toEqual([])
  })
  it('frees more room when the browser gives less than promised', async () => {
    const clips = storage(1_000, 90)
    await clips.put('/1', clip(40), none)
    await clips.put('/2', clip(40), none)
    expect(await clips.put('/3', clip(40), none)).toEqual(['/1'])
    expect(await clips.list()).toEqual(['/2', '/3'])
  })
  it('survives a broken index', async () => {
    const index = fakeIndex()
    index.setItem('vollyai-clip-index', '{broken')
    const warn = vi.fn()
    const clips = createCacheClips({
      caches: fakeCaches() as unknown as CacheStorage,
      index,
      cap: async () => 100,
    })
    await clips.put('/1', clip(10), none).catch(warn)
    expect(warn).not.toHaveBeenCalled()
    expect(await clips.list()).toEqual(['/1'])
  })
})
