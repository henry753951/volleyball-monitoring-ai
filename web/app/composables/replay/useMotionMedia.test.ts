import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { prefetchMotion, useMotionMedia } from './useMotionMedia'

const missing = (hint?: string) =>
  new Response(null, { status: 404, headers: hint ? { 'Retry-After': hint } : {} })
const ready = (runId: string) => Response.json({ version: 1, runId, frames: [{}] })

describe('motion media after the main analysis', () => {
  const request = vi.fn<typeof fetch>()
  const availability = vi.fn()
  let scope: ReturnType<typeof effectScope>
  function view(segments = false) {
    const run = ref<string | null>('a')
    const result = scope.run(() => useMotionMedia(() => run.value, segments, availability))!
    return { ...result, run }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', request)
    scope = effectScope()
  })
  afterEach(() => {
    scope.stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.resetAllMocks()
  })

  it('stops the downloads of rallies that were stepped over', () => {
    const signals: AbortSignal[] = []
    request.mockImplementation((_url, init) => {
      signals.push(init!.signal!)
      return new Promise(() => undefined)
    })
    for (const run of ['p1', 'p2', 'p3', 'p4', 'p5']) prefetchMotion(run)
    expect(signals.map(signal => signal.aborted)).toEqual([true, true, false, false, false])
  })

  it.each([true, false])(
    'retrieves media that arrives later without changing the rally, segmentation=%s',
    async segments => {
      request.mockResolvedValueOnce(missing('4')).mockResolvedValueOnce(ready('a'))
      const { media, status } = view(segments)
      await vi.advanceTimersByTimeAsync(3999)
      expect(request).toHaveBeenCalledTimes(1)
      expect(status.value).toContain('自動重試')
      expect(availability.mock.calls).toEqual([[undefined]])
      await vi.advanceTimersByTimeAsync(1)
      expect(request).toHaveBeenLastCalledWith(
        '/api/v1/analysis-runs/a/motion' + (segments ? '?layer=segments' : '?format=pack'),
        expect.objectContaining({ cache: 'no-cache', credentials: 'include' }),
      )
      expect(media.value?.runId).toBe('a')
      expect(status.value).toBe('')
      expect(availability).toHaveBeenLastCalledWith(true)
      await vi.runAllTimersAsync()
      expect(request).toHaveBeenCalledTimes(2)
    },
  )

  it('uses what was loaded ahead once, and asks again when that failed', async () => {
    vi.useRealTimers()
    request.mockImplementation(async url => {
      const run = String(url).split('/')[4]!
      if (run === 'c' && request.mock.calls.length < 3) throw new Error('line')
      return ready(run)
    })
    prefetchMotion('b')
    prefetchMotion('b')
    prefetchMotion('c')
    prefetchMotion(null)
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    await new Promise(resolve => setTimeout(resolve, 5))
    const { media, run } = view()
    run.value = 'b'
    await vi.waitFor(() => expect(media.value?.runId).toBe('b'))
    const asked = (id: string) =>
      request.mock.calls.filter(([url]) => String(url).split('/')[4] === id).length
    expect(asked('b')).toBe(1)
    run.value = 'c'
    await vi.waitFor(() => expect(media.value?.runId).toBe('c'))
    expect(asked('c')).toBe(2)
  })

  it('backs off and makes at most four retries', async () => {
    request.mockImplementation(async () => missing('4'))
    const { status } = view()
    for (const [attempt, delay] of [4000, 8000, 16000, 32000].entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1)
      expect(request).toHaveBeenCalledTimes(attempt + 1)
      await vi.advanceTimersByTimeAsync(1)
    }
    await vi.runAllTimersAsync()
    expect(request).toHaveBeenCalledTimes(5)
    expect(availability).toHaveBeenLastCalledWith(false)
    expect(status.value).toBe('本回合尚無動作資料')
  })

  it.each([undefined, '0', '-1', 'soon', '9900'])(
    'does not retry an old run or invalid hint %s',
    async hint => {
      request.mockResolvedValue(missing(hint))
      view()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(request).toHaveBeenCalledTimes(1)
      expect(availability).toHaveBeenLastCalledWith(false)
    },
  )

  it('does not retry permission or provider errors', async () => {
    request.mockResolvedValue(new Response(null, { status: 503, headers: { 'Retry-After': '4' } }))
    const { status } = view()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(request).toHaveBeenCalledTimes(1)
    expect(status.value).toBe('動作暫時讀不到')
  })

  it('cancels scheduled work on switching, disabling and unmounting', async () => {
    request.mockImplementation(async () => missing('4'))
    const { run } = view()
    await vi.advanceTimersByTimeAsync(100)
    run.value = 'b'
    await vi.advanceTimersByTimeAsync(100)
    run.value = null
    await vi.advanceTimersByTimeAsync(10_000)
    expect(request).toHaveBeenCalledTimes(2)
    run.value = 'c'
    await vi.advanceTimersByTimeAsync(100)
    scope.stop()
    await vi.runAllTimersAsync()
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('aborts an in-flight retry and ignores its late response', async () => {
    let finish!: (response: Response) => void
    request
      .mockResolvedValueOnce(missing('4'))
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve
          }),
      )
      .mockResolvedValueOnce(ready('b'))
    const { run, media } = view()
    await vi.advanceTimersByTimeAsync(4000)
    const signal = request.mock.calls[1]![1]!.signal!
    expect(signal.aborted).toBe(false)
    run.value = 'b'
    await nextTick()
    expect(signal.aborted).toBe(true)
    finish(ready('a'))
    await vi.advanceTimersByTimeAsync(0)
    expect(media.value?.runId).toBe('b')
    expect(availability.mock.calls).toEqual([[undefined], [undefined], [true]])
  })
})
