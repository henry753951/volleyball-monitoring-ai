import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryClips } from './clipStorage'
import { createClipStore, isStorableClip, type ClipStoreOptions } from './clipStore'
import { createNetHealth } from '../app/netHealth'

const url = (id: string) => `/api/v1/analysis/rallies/r/clip?clipJobId=${id}`

/** A server whose clips arrive when the test says so. */
function server() {
  const requests: {
    id: string
    range: string | null
    aborted: () => boolean
    send: (bytes: number) => void
    end: () => void
    fail: () => void
  }[] = []
  let status = 200
  const SIZE = 100
  const fetchImpl = vi.fn(async (address: string | URL | Request, init?: RequestInit) => {
    if (status !== 200) return new Response('', { status })
    const range = new Headers(init?.headers).get('range')
    const from = Number(/\d+/.exec(range ?? '')?.[0] ?? 0)
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value
      },
    })
    requests.push({
      id: String(address).split('=')[1]!,
      range,
      aborted: () => init?.signal?.aborted ?? false,
      send: bytes => controller.enqueue(new Uint8Array(bytes)),
      end: () => controller.close(),
      fail: () => controller.error(new TypeError('Load failed')),
    })
    return new Response(body, {
      status: from ? 206 : 200,
      headers: {
        'content-length': String(SIZE - from),
        etag: '"one"',
        ...(from ? { 'content-range': `bytes ${from}-${SIZE - 1}/${SIZE}` } : {}),
      },
    })
  })
  return {
    requests,
    fetchImpl,
    answer: (next: number) => {
      status = next
    },
    finish(index: number) {
      const from = Number(/\d+/.exec(requests[index]!.range ?? '')?.[0] ?? 0)
      requests[index]!.send(SIZE - from)
      requests[index]!.end()
    },
  }
}

function setup(options: Partial<ClipStoreOptions> = {}) {
  const line = server()
  const storage = createMemoryClips()
  const health = createNetHealth()
  const store = createClipStore({
    storage,
    health,
    fetchImpl: line.fetchImpl as unknown as typeof fetch,
    ...options,
  })
  return { line, storage, health, store }
}
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  let count = 0
  URL.createObjectURL = vi.fn(() => `blob:${++count}`)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => vi.useRealTimers())

it('stores only addresses that name one finished clip', () => {
  expect(isStorableClip(url('a'))).toBe(true)
  expect(isStorableClip('/api/v1/analysis/rallies/r/clip')).toBe(false)
  expect(isStorableClip('https://elsewhere.example/clip?clipJobId=a')).toBe(false)
})

describe('createClipStore', () => {
  it('loads one clip at a time in the order asked for and hands out the stored one', async () => {
    const { line, store } = setup()
    store.prefetch([url('a'), url('b')], 'next')
    await settle()
    expect(line.requests.map(item => item.id)).toEqual(['a'])
    expect(await store.acquire(url('a'))).toBeNull()
    line.requests[0]!.send(40)
    await settle()
    expect(store.status(url('a'))).toEqual({ state: 'loading', progress: 0.4 })
    expect(store.queue).toMatchObject({ loading: 1, waiting: 1, ready: 0 })
    line.requests[0]!.send(60)
    line.requests[0]!.end()
    await settle()
    expect(store.status(url('a'))).toEqual({ state: 'ready', progress: 1 })
    expect(line.requests.map(item => item.id)).toEqual(['a', 'b'])
    expect(await store.acquire(url('a'))).toBe('blob:1')
    expect(await store.acquire(url('a'))).toBe('blob:1')
  })

  it('stops a later clip for the one that is on air, and continues it from where it was', async () => {
    const { line, store } = setup()
    store.prefetch([url('soon')], 'soon')
    await settle()
    line.requests[0]!.send(30)
    await settle()
    store.prefetch([url('air')], 'air')
    await settle()
    expect(line.requests[0]!.aborted()).toBe(true)
    expect(line.requests[1]!.id).toBe('air')
    line.finish(1)
    await settle()
    expect(line.requests[2]).toMatchObject({ id: 'soon', range: 'bytes=30-' })
    line.finish(2)
    await settle()
    expect(store.status(url('soon')).state).toBe('ready')
  })

  it('continues after the line broke instead of starting again', async () => {
    const { line, store } = setup()
    store.prefetch([url('a')], 'next')
    await settle()
    line.requests[0]!.send(70)
    await settle()
    line.requests[0]!.fail()
    await settle()
    expect(line.requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_300)
    expect(line.requests[1]!.range).toBe('bytes=70-')
    line.finish(1)
    await settle()
    expect((await store.acquire(url('a')))?.startsWith('blob:')).toBe(true)
  })

  it('does not store a clip that ended too early', async () => {
    const { line, storage, store } = setup()
    store.prefetch([url('a')], 'next')
    await settle()
    line.requests[0]!.send(70)
    line.requests[0]!.end()
    await settle()
    expect(await storage.list()).toEqual([])
    expect(store.status(url('a')).state).toBe('loading')
  })

  it('gives up at once when the clip does not exist', async () => {
    const { line, store } = setup()
    line.answer(404)
    store.prefetch([url('a')], 'next')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(line.fetchImpl).toHaveBeenCalledTimes(1)
    expect(store.status(url('a')).state).toBe('failed')
  })

  it('asks a broken server only a few times', async () => {
    const { line, store } = setup()
    line.answer(502)
    store.prefetch([url('a')], 'next')
    await vi.advanceTimersByTimeAsync(300_000)
    expect(line.fetchImpl).toHaveBeenCalledTimes(6)
    expect(store.status(url('a')).state).toBe('failed')
    line.answer(200)
    store.prefetch([url('a')], 'air')
    await settle()
    expect(line.requests).toHaveLength(1)
  })

  it('gives up a broken clip although other questions are answered, and lets the others pass', async () => {
    const { line, health, store } = setup()
    line.answer(500)
    store.prefetch([url('bad')], 'air')
    await settle()
    line.answer(200)
    store.prefetch([url('good')], 'next')
    await settle()
    expect(line.requests.map(item => item.id)).toEqual(['good'])
    line.finish(0)
    line.answer(500)
    for (let poll = 0; poll < 30; poll += 1) {
      await vi.advanceTimersByTimeAsync(2_000)
      health.noteAnswer()
    }
    expect(line.fetchImpl).toHaveBeenCalledTimes(7)
    expect(store.status(url('bad')).state).toBe('failed')
  })

  it('lets a clip that nobody waits for any more step behind the next one', async () => {
    const { line, store } = setup()
    store.prefetch([url('old')], 'air')
    await settle()
    store.demote(url('old'))
    store.prefetch([url('new')], 'next')
    await settle()
    expect(line.requests[0]!.aborted()).toBe(true)
    expect(line.requests[1]!.id).toBe('new')
  })

  it('leaves the line to a live picture that runs dry, but not for ever', async () => {
    const { line, store } = setup()
    store.prefetch([url('a')], 'next')
    await settle()
    line.requests[0]!.send(40)
    await settle()
    store.yieldToLive(true)
    expect(line.requests[0]!.aborted()).toBe(true)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(line.requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(8_000)
    expect(line.requests[1]!.range).toBe('bytes=40-')
    store.yieldToLive(true)
    expect(line.requests[1]!.aborted()).toBe(false)
    // What the director has taken goes on.
    store.prefetch([url('a')], 'air')
    await vi.advanceTimersByTimeAsync(7_000)
    line.requests[1]!.send(20)
    await vi.advanceTimersByTimeAsync(6_000)
    store.yieldToLive(true)
    expect(line.requests[1]!.aborted()).toBe(false)
  })

  it('goes on at once when the line is back', async () => {
    let online = false
    const { line, health, store } = setup({ online: () => online })
    store.prefetch([url('a')], 'next')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(line.requests).toHaveLength(0)
    online = true
    health.noteOnline(false)
    health.noteOnline(true)
    await settle()
    expect(line.requests).toHaveLength(1)
  })

  it('leaves the line to a clip that plays from the network', async () => {
    const { line, store } = setup()
    store.prefetch([url('a')], 'next')
    store.prefetch([url('later')], 'soon')
    await settle()
    store.prefetch([url('a')], 'air')
    const stop = store.stream(url('a'))
    expect(line.requests[0]!.aborted()).toBe(true)
    await settle()
    expect(line.requests).toHaveLength(1)
    stop()
    await settle()
    expect(line.requests[1]!.id).toBe('later')
  })

  it('loads no clips for later while saving data', async () => {
    const { line, store } = setup({ saver: () => true })
    store.prefetch([url('later')], 'soon')
    store.prefetch([url('next')], 'next')
    await settle()
    line.finish(0)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(line.requests.map(item => item.id)).toEqual(['next'])
  })

  it('removes the oldest clip when the cap is reached and says so', async () => {
    let now = 0
    const announce = vi.fn()
    const { line, store } = setup({ storage: createMemoryClips(250, () => ++now), announce })
    store.prefetch([url('a'), url('b'), url('c')], 'next')
    for (const index of [0, 1, 2]) {
      await settle()
      line.finish(index)
    }
    await settle()
    expect(store.status(url('a')).state).toBe('idle')
    expect(store.queue.ready).toBe(2)
    expect(announce).toHaveBeenCalledWith({ type: 'stored', url: url('c'), dropped: [url('a')] })
  })

  it('knows the clips of an earlier visit and does not load them again', async () => {
    const storage = createMemoryClips()
    await storage.put(url('a'), new Blob(['x']), new Set())
    const { line, store } = setup({ storage })
    store.prefetch([url('a')], 'air')
    await settle()
    expect(line.requests).toHaveLength(0)
    expect(store.status(url('a')).state).toBe('ready')
  })

  it('uses a clip that the other window has stored', async () => {
    const storage = createMemoryClips()
    const { line, store } = setup({ storage })
    await settle()
    await storage.put(url('a'), new Blob(['x']), new Set())
    store.hear({ type: 'stored', url: url('a'), dropped: [] })
    store.prefetch([url('a')], 'next')
    await settle()
    expect(line.requests).toHaveLength(0)
    expect(await store.acquire(url('a'))).toBe('blob:1')
  })

  it('says at once that a clip is here when its download was dropped meanwhile', async () => {
    const { store } = setup()
    store.prefetch([url('a')], 'next')
    await settle()
    // The other window was quicker, and a player here went on from the network.
    store.hear({ type: 'stored', url: url('a'), dropped: [] })
    store.stream(url('a'))
    store.prefetch([url('a')], 'next')
    expect(store.status(url('a'))).toEqual({ state: 'ready', progress: 1 })
  })

  it('falls back when the storage lost or refuses a clip', async () => {
    const broken = {
      list: async () => [url('a')],
      get: async () => null,
      put: async () => false as const,
      clear: async () => undefined,
    }
    const { line, store } = setup({ storage: broken })
    await settle()
    expect(await store.acquire(url('a'))).toBeNull()
    expect(store.status(url('a')).state).toBe('idle')
    store.prefetch([url('b')], 'next')
    await settle()
    line.finish(0)
    await settle()
    expect(store.status(url('b')).state).toBe('failed')
  })

  it('keeps a picture address until a moment after its last player left', async () => {
    const storage = createMemoryClips()
    await storage.put(url('a'), new Blob(['x']), new Set())
    const { store } = setup({ storage })
    await store.acquire(url('a'))
    store.release(url('a'))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await store.acquire(url('a'))).toBe('blob:1')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    store.release(url('a'))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1')
  })

  it('drops everything on logout, also what is still arriving', async () => {
    const { line, storage, store } = setup()
    store.prefetch([url('a'), url('b')], 'next')
    await settle()
    line.finish(0)
    await settle()
    await store.clear()
    expect(line.requests[1]!.aborted()).toBe(true)
    await settle()
    expect(await storage.list()).toEqual([])
    expect(store.queue).toMatchObject({ loading: 0, ready: 0, waiting: 0 })
  })

  it('stops what is still arriving when another window logs out', async () => {
    const { line, storage, store } = setup()
    store.prefetch([url('a')], 'air')
    await settle()
    store.hear({ type: 'cleared' })
    expect(line.requests[0]!.aborted()).toBe(true)
    await settle()
    expect(await storage.list()).toEqual([])
    expect(store.status(url('a')).state).toBe('idle')
  })

  it('keeps clips in memory when the device refuses them, and loads each only once', async () => {
    const announce = vi.fn()
    const refuses = {
      ...createMemoryClips(),
      put: vi.fn(async () => {
        throw new DOMException('full', 'QuotaExceededError')
      }),
    }
    const { line, store } = setup({ storage: refuses, announce })
    store.prefetch([url('a'), url('b')], 'next')
    await settle()
    line.finish(0)
    await settle()
    line.finish(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(line.requests).toHaveLength(2)
    expect(refuses.put).toHaveBeenCalledTimes(1)
    expect(await store.acquire(url('a'))).toBe('blob:1')
    expect(store.status(url('b')).state).toBe('ready')
    expect(announce).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'stored' }))
  })

  it('measures the line and then loads two clips at once', async () => {
    const { line, health, store } = setup()
    store.prefetch([url('a'), url('b'), url('c')], 'next')
    await settle()
    line.requests[0]!.send(1)
    await vi.advanceTimersByTimeAsync(1_000)
    line.requests[0]!.send(3_000_000)
    await settle()
    expect(store.queue.bytesPerSecond).toBe(3_000_000)
    expect(health.snapshot().downKbps).toBe(24_000)
    store.pump()
    await settle()
    expect(line.requests.map(item => item.id)).toEqual(['a', 'b'])
  })

  it('does not load a clip that has no room anyway', async () => {
    const { line, store } = setup({ storage: createMemoryClips(50) })
    store.prefetch([url('a')], 'air')
    await settle()
    expect(line.requests).toHaveLength(1)
    expect(line.requests[0]!.aborted()).toBe(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(line.requests).toHaveLength(1)
    expect(store.status(url('a')).state).toBe('failed')
  })
})
