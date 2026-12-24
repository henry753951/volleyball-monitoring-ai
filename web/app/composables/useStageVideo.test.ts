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
