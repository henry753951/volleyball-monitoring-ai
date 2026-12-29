import { flushPromises } from '@vue/test-utils'
import { effectScope, nextTick, ref, watch } from 'vue'
import { beforeEach, expect, it, vi } from 'vitest'
import { clipStatus, prefetchClips, useClipSource } from './useClipStore'

const url = (id: string) => `/api/v1/analysis/rallies/r/clip?clipJobId=${id}`
let answer: () => Promise<Response>

beforeEach(() => {
  URL.createObjectURL = () => 'blob:local'
  URL.revokeObjectURL = () => undefined
  answer = async () => new Response(new Uint8Array(10), { headers: { 'content-length': '10' } })
  vi.stubGlobal(
    'fetch',
    vi.fn(() => answer()),
  )
})

it('plays from the network at once, and keeps doing so when the clip is stored meanwhile', async () => {
  const scope = effectScope()
  const clip = scope.run(() => useClipSource(url('a')))!
  await flushPromises()
  await flushPromises()
  expect(clip.src.value).toBe(url('a'))
  expect(clip.state.value).toBe('idle')
  prefetchClips([url('a')], 'air')
  await vi.waitFor(() => expect(clip.state.value).toBe('ready'))
  expect(clip.src.value).toBe(url('a'))
  clip.reload()
  await vi.waitFor(() => expect(clip.src.value).toBe('blob:local'))
  scope.stop()
})

it('starts a stored clip from the device and follows its address', async () => {
  prefetchClips([url('b')], 'next')
  await vi.waitFor(() => expect(clipStatus(url('b')).state).toBe('ready'))
  const address = ref<string | null>(null)
  const scope = effectScope()
  const clip = scope.run(() => useClipSource(address))!
  expect(clip.src.value).toBeNull()
  address.value = url('b')
  await vi.waitFor(() => expect(clip.src.value).toBe('blob:local'))
  address.value = url('unknown')
  await nextTick()
  expect(clip.src.value).toBe(url('unknown'))
  address.value = '/other/video.mp4'
  await nextTick()
  expect(clip.src.value).toBe('/other/video.mp4')
  scope.stop()
})

it('reads the copy on the device twice, then plays from the network', async () => {
  prefetchClips([url('d')], 'next')
  await vi.waitFor(() => expect(clipStatus(url('d')).state).toBe('ready'))
  const address = ref(url('d'))
  const scope = effectScope()
  const clip = scope.run(() => useClipSource(address))!
  await vi.waitFor(() => expect(clip.onDevice.value).toBe(true))
  // Taken away and given again, so that the player really starts anew.
  const seen: (string | null)[] = []
  const stop = watch(clip.src, value => seen.push(value), { flush: 'sync' })
  clip.reload()
  await vi.waitFor(() => expect(seen).toEqual([null, 'blob:local']))
  stop()
  clip.reload()
  await vi.waitFor(() => expect(clip.src.value).toBe(url('d')))
  expect(clip.onDevice.value).toBe(false)
  // Also when the network fails once more: the bad copy never comes back.
  clip.reload()
  await flushPromises()
  await flushPromises()
  expect(clip.src.value).toBe(url('d'))
  scope.stop()
})

it('never waits for a clip that will not come', async () => {
  answer = () => Promise.reject(new TypeError('Load failed'))
  prefetchClips([url('c')], 'next')
  const scope = effectScope()
  const clip = scope.run(() => useClipSource(url('c')))!
  await nextTick()
  expect(clip.src.value).toBe(url('c'))
  scope.stop()
})

it('keeps to the copy on the device while there is no line', async () => {
  prefetchClips([url('e')], 'next')
  await vi.waitFor(() => expect(clipStatus(url('e')).state).toBe('ready'))
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const scope = effectScope()
  const clip = scope.run(() => useClipSource(url('e')))!
  for (let error = 0; error < 3; error += 1) {
    await vi.waitFor(() => expect(clip.onDevice.value).toBe(true))
    clip.reload()
    await nextTick()
  }
  await vi.waitFor(() => expect(clip.onDevice.value).toBe(true))
  scope.stop()
  vi.restoreAllMocks()
})
