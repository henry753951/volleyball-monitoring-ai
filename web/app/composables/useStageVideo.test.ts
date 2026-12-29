// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { useStageVideo } from './useStageVideo'

const url = (id: string) => `/api/v1/analysis/rallies/r/clip?clipJobId=${id}`
const asked: string[] = []

beforeEach(() => {
  asked.length = 0
  URL.createObjectURL = () => 'blob:local'
  URL.revokeObjectURL = () => undefined
  HTMLMediaElement.prototype.pause = vi.fn()
  HTMLMediaElement.prototype.load = vi.fn()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string) => {
      asked.push(address)
      return new Response(new Uint8Array(10), { headers: { 'content-length': '10' } })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function open(id: string, options: { stored?: boolean; wait?: () => boolean }) {
  let clip!: ReturnType<typeof useStageVideo>
  const element = ref<HTMLVideoElement | null>(null)
  const view = mount(
    defineComponent({
      setup() {
        clip = useStageVideo(
          () => element.value,
          () => url(id),
          { part: () => ({ from: 0, to: null }), ...options },
        )
        return () => (clip.src.value ? h('video', { ref: element, src: clip.src.value }) : null)
      },
    }),
  )
  return { clip, element, view }
}

it('loads a stored clip once and plays the copy, never the address', async () => {
  const { clip, view } = open('a', { stored: true })
  await vi.waitFor(() => expect(clip.src.value).toBe('blob:local'))
  expect(asked).toEqual([url('a')])
  view.unmount()
})

it('asks for nothing while the big screen loads the clip', async () => {
  const busy = ref(true)
  const { clip, view } = open('b', { stored: true, wait: () => busy.value })
  await new Promise(resolve => setTimeout(resolve, 600))
  expect(asked).toEqual([])
  expect(clip.src.value).toBeNull()
  busy.value = false
  await vi.waitFor(() => expect(clip.src.value).toBe('blob:local'))
  expect(asked).toEqual([url('b')])
  view.unmount()
})

it('empties a video that is removed, once its scene is gone', async () => {
  const { element, view } = open('c', {})
  await vi.waitFor(() => expect(element.value).not.toBeNull())
  const video = element.value!
  view.unmount()
  expect(video.pause).toHaveBeenCalled()
  await vi.waitFor(() => expect(video.hasAttribute('src')).toBe(false), { timeout: 2_000 })
})

it('gives up a clip that stops after its first data', async () => {
  vi.useFakeTimers()
  const { clip, element, view } = open('d', {})
  await vi.advanceTimersByTimeAsync(500)
  Object.defineProperty(element.value!, 'readyState', { value: 1 })
  await vi.advanceTimersByTimeAsync(50_000)
  expect(clip.state.value).toBe('loading')
  await vi.advanceTimersByTimeAsync(15_000)
  expect(clip.state.value).toBe('failed')
  view.unmount()
  vi.useRealTimers()
})

it('plays from the address when storing the clip stands still', async () => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => undefined)),
  )
  const { clip, view } = open('e', { stored: true })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(clip.src.value).toBeNull()
  await vi.advanceTimersByTimeAsync(15_000)
  expect(clip.src.value).toBe(url('e'))
  view.unmount()
  vi.useRealTimers()
})
