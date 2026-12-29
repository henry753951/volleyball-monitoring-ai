import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { overlayRetryDelay } from '~/services/annotation-workstation/analysis-frame-chunks.service'
import { useAnalysisFrameChunks } from './useAnalysisFrameChunks'

afterEach(() => vi.unstubAllGlobals())

describe('overlayRetryDelay', () => {
  it('waits longer after each failure, up to a limit', () => {
    expect([1, 2, 3, 4, 5, 9].map(overlayRetryDelay)).toEqual([
      1_000, 2_000, 4_000, 8_000, 15_000, 15_000,
    ])
  })
})

describe('useAnalysisFrameChunks power state', () => {
  it('does not request or decode AnalysisData while disabled', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const enabled = ref(false)
    const wrapper = mount(
      defineComponent({
        setup() {
          useAnalysisFrameChunks(
            () => 'analysis',
            () => 0,
            enabled,
          )
          return () => h('div')
        },
      }),
    )

    await nextTick()
    expect(fetchMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('aborts an in-flight manifest request when AnalysisData display is switched off', async () => {
    let signal: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        signal = init?.signal ?? undefined
        return new Promise<Response>((_resolve, reject) =>
          signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          ),
        )
      }),
    )
    const enabled = ref(true)
    const wrapper = mount(
      defineComponent({
        setup() {
          useAnalysisFrameChunks(
            () => 'analysis',
            () => 0,
            enabled,
          )
          return () => h('div')
        },
      }),
    )

    await nextTick()
    expect(signal?.aborted).toBe(false)
    enabled.value = false
    await nextTick()
    expect(signal?.aborted).toBe(true)
    wrapper.unmount()
  })
})

describe('useAnalysisFrameChunks on a bad line', () => {
  const HASH = 'a'.repeat(64)
  const manifest = {
    schema_version: '1.0.0',
    analysis_id: 'analysis',
    analysis_data_version: '1',
    video: { width: 1920, height: 1080, fps: { num: 60, den: 1 }, total_frames: '480' },
    frame_timing: null,
    chunk_frame_count: 120,
    chunks: [0, 1, 2, 3].map(index => ({
      chunk_index: index,
      start_frame_index: String(index * 120),
      frame_count: 120,
      url: `/chunks/${index}`,
      byte_length: '1',
      sha256: HASH,
    })),
    action_taxonomy: null,
  }
  function player(fetchMock: (url: string) => Promise<Response>) {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string | URL) => fetchMock(String(url))),
    )
    const frame = ref(0)
    let overlay!: ReturnType<typeof useAnalysisFrameChunks>
    const wrapper = mount(
      defineComponent({
        setup() {
          overlay = useAnalysisFrameChunks(() => 'analysis', frame)
          return () => h('div')
        },
      }),
    )
    const asked = (part: string) =>
      vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(part)).length
    return { frame, overlay, wrapper, asked }
  }
  afterEach(() => vi.useRealTimers())

  it('asks at most five times per chunk in ten seconds of playback', async () => {
    vi.useFakeTimers()
    const { frame, overlay, wrapper, asked } = player(async url =>
      url.includes('manifest') ? Response.json(manifest) : Promise.reject(new TypeError('x')),
    )
    await vi.advanceTimersByTimeAsync(0)
    for (let step = 1; step <= 600; step += 1) {
      frame.value = step % 100
      await vi.advanceTimersByTimeAsync(16)
    }
    expect(asked('/chunks/0')).toBeLessThanOrEqual(5)
    expect(asked('/chunks/0')).toBeGreaterThan(1)
    expect(overlay.error.value?.message).toBe('疊圖稍後補上')
    expect(overlay.retrying.value).toBe(true)
    wrapper.unmount()
    const before = asked('/chunks/')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked('/chunks/')).toBe(before)
  })

  it('asks for a failed manifest again by itself', async () => {
    vi.useFakeTimers()
    let works = false
    const { overlay, wrapper } = player(async url => {
      if (url.includes('manifest') && works) return Response.json(manifest)
      throw new TypeError('x')
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay.retrying.value).toBe(true)
    expect(overlay.pending.value).toBe(false)
    works = true
    await vi.advanceTimersByTimeAsync(1_000)
    expect(overlay.manifest.value?.analysis_id).toBe('analysis')
    wrapper.unmount()
  })

  it('does not ask again when the rally has no overlay', async () => {
    vi.useFakeTimers()
    const { overlay, wrapper, asked } = player(async () => new Response('', { status: 404 }))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(asked('manifest')).toBe(1)
    expect(overlay.retrying.value).toBe(false)
    expect(overlay.error.value?.message).toBe('這個回合沒有疊圖資料')
    wrapper.unmount()
  })
})
