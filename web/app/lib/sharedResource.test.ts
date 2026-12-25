import { watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNetHealth } from './netHealth'
import { createSharedResource, type SharedResourceOptions } from './sharedResource'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

const setHidden = (hidden: boolean) =>
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(hidden ? 'hidden' : 'visible')

function resource(options: Partial<SharedResourceOptions<object>> = {}) {
  const load = vi.fn<() => Promise<object | null>>()
  const health = createNetHealth()
  const shared = createSharedResource<object>({
    load,
    pollDelay: context =>
      context.visible ? (context.failures ? 1_000 * context.failures : context.wantedMs) : null,
    joinRefresh: false,
    readableError: () => new Error('暫時讀不到資料'),
    health,
    ...options,
  })
  return { load, health, shared }
}

beforeEach(() => {
  vi.useFakeTimers()
  setHidden(false)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const settle = () => vi.advanceTimersByTimeAsync(0)

describe('createSharedResource', () => {
  it('sends one request for several readers and polls at the fastest rate asked for', async () => {
    const { load, shared } = resource()
    load.mockResolvedValue({})
    const leaveSlow = shared.subscribe(15_000)
    const leaveFast = shared.subscribe(2_000)
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(load).toHaveBeenCalledTimes(2)
    leaveFast()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(load).toHaveBeenCalledTimes(2)
    leaveSlow()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('shows a slow answer at once and never lets polls pile up behind it', async () => {
    const { load, shared } = resource()
    const slow = deferred<object>()
    load.mockReturnValueOnce(slow.promise).mockResolvedValue({})
    shared.subscribe(2_000)
    await vi.advanceTimersByTimeAsync(9_000)
    expect(load).toHaveBeenCalledTimes(1)
    expect(shared.pending.value).toBe(true)
    slow.resolve({ first: true })
    await settle()
    expect(shared.pending.value).toBe(false)
    expect(shared.data.value).toEqual({ first: true })
    expect(load).toHaveBeenCalledTimes(1)
    shared.dispose()
  })

  it('does not wake readers for an equal answer, but moves the time', async () => {
    const { load, shared } = resource()
    const same = {}
    load.mockResolvedValue(same)
    const woke = vi.fn()
    watch(shared.data, woke, { flush: 'sync' })
    shared.subscribe(2_000)
    await settle()
    const first = shared.lastUpdatedAt.value!.getTime()
    await vi.advanceTimersByTimeAsync(4_000)
    expect(load).toHaveBeenCalledTimes(3)
    expect(woke).toHaveBeenCalledTimes(1)
    expect(shared.lastUpdatedAt.value!.getTime()).toBe(first + 4_000)
    shared.dispose()
  })

  it('keeps the data through failures, waits longer each time and recovers at once', async () => {
    const { load, health, shared } = resource()
    load.mockResolvedValueOnce({ score: 1 }).mockRejectedValue(new Error('Load failed'))
    shared.subscribe(2_000)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(shared.error.value?.message).toBe('暫時讀不到資料')
    expect(shared.data.value).toEqual({ score: 1 })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(load).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1_900)
    expect(load).toHaveBeenCalledTimes(3)
    load.mockResolvedValue({ score: 2 })
    health.noteOnline(false)
    health.noteOnline(true)
    await settle()
    expect(load).toHaveBeenCalledTimes(4)
    expect(shared.error.value).toBeNull()
    expect(shared.data.value).toEqual({ score: 2 })
    shared.dispose()
  })

  it('ends the loading state after a failed first request and tries again without polling', async () => {
    const { load, shared } = resource()
    load.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ ok: true })
    shared.subscribe(0)
    await settle()
    expect(shared.pending.value).toBe(false)
    expect(shared.error.value).not.toBeNull()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(shared.data.value).toEqual({ ok: true })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(load).toHaveBeenCalledTimes(2)
    shared.dispose()
  })

  it('stops while hidden and asks at once when it is seen again', async () => {
    const { load, shared } = resource()
    load.mockResolvedValue({})
    shared.subscribe(2_000)
    await settle()
    setHidden(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(load).toHaveBeenCalledTimes(1)
    setHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(load).toHaveBeenCalledTimes(2)
    shared.dispose()
  })

  it('shows known data to the next page without a loading state', async () => {
    const { load, shared } = resource()
    load.mockResolvedValueOnce({ page: 1 })
    shared.subscribe(2_000)()
    await settle()
    await vi.advanceTimersByTimeAsync(5_000)
    load.mockReturnValueOnce(deferred<object>().promise)
    shared.subscribe(2_000)
    expect(shared.pending.value).toBe(false)
    expect(shared.refreshing.value).toBe(false)
    expect(shared.data.value).toEqual({ page: 1 })
    expect(load).toHaveBeenCalledTimes(2)
    shared.dispose()
  })

  it('uses the stored copy only until the server has answered', async () => {
    const server = deferred<object>()
    const { load, shared } = resource({
      restore: async () => ({ value: { old: true }, at: 1_000 }),
    })
    load.mockReturnValueOnce(server.promise).mockResolvedValue({ old: false })
    shared.subscribe(0)
    await settle()
    expect(shared.data.value).toEqual({ old: true })
    expect(shared.pending.value).toBe(false)
    expect(shared.lastUpdatedAt.value!.getTime()).toBe(1_000)
    server.resolve({ old: false })
    await settle()
    expect(shared.data.value).toEqual({ old: false })
    shared.dispose()

    const late = deferred<{ value: object; at: number }>()
    const second = resource({ restore: () => late.promise })
    second.load.mockResolvedValue({ fresh: true })
    second.shared.subscribe(0)
    await settle()
    late.resolve({ value: { fresh: false }, at: 1 })
    await settle()
    expect(second.shared.data.value).toEqual({ fresh: true })
    second.shared.dispose()
  })

  it('asks once more when a change is announced during a request', async () => {
    const { load, shared } = resource()
    const running = deferred<object>()
    load.mockReturnValueOnce(running.promise).mockResolvedValue({ new: true })
    shared.subscribe(0)
    shared.invalidate()
    shared.invalidate()
    await vi.advanceTimersByTimeAsync(40)
    running.resolve({ new: false })
    await settle()
    expect(load).toHaveBeenCalledTimes(2)
    expect(shared.data.value).toEqual({ new: true })
    shared.dispose()
  })

  it('brings the next poll forward after a nudge, with a pause', async () => {
    const { load, shared } = resource()
    load.mockResolvedValue({})
    shared.subscribe(60_000)
    await settle()
    shared.nudge(3_000)
    await vi.advanceTimersByTimeAsync(2_900)
    expect(load).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(load).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(load).toHaveBeenCalledTimes(2)
    shared.dispose()
  })

  it('never shows an answer that was asked for before the data was dropped', async () => {
    const { load, shared } = resource()
    const old = deferred<object>()
    load.mockReturnValueOnce(old.promise).mockResolvedValue({ person: 'b' })
    shared.subscribe(0)
    shared.forget()
    old.resolve({ person: 'a' })
    await settle()
    expect(shared.data.value).toEqual({ person: 'b' })
    shared.dispose()
  })
})
