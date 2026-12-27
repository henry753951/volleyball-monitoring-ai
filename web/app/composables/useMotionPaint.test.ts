import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { motionFrameTime, useMotionPaint } from './useMotionPaint'

function clip() {
  return Object.assign(new EventTarget(), {
    paused: false,
    ended: false,
    seeking: false,
    currentTime: 0.06,
    readyState: 4,
  })
}

describe('display time between presented samples', () => {
  it('uses the duration of this sample, with no extrapolation or drift from wall time', () => {
    const video = clip()
    const timeline = ['0', '40000', '120000', '150000']
    const at = () => motionFrameTime(video as HTMLVideoElement, 1, timeline, 30)
    expect(at()).toBeCloseTo(1.25)
    video.currentTime = 0.1
    expect(at()).toBeCloseTo(1.75)
    video.currentTime = 8
    expect(at()).toBe(2)
    video.currentTime = 0.02
    expect(at()).toBeCloseTo(0.5)
    video.currentTime = 0.08
    video.paused = true
    expect(at()).toBe(1)
    video.paused = false
    video.seeking = true
    expect(at()).toBe(1)
    video.seeking = false
    video.ended = true
    expect(at()).toBe(1)
  })
  it('keeps the planned camera moving through a late callback without advancing player identity', () => {
    const video = clip()
    const timeline = ['0', '40000', '80000', '100000']
    const at = (index: number) =>
      motionFrameTime(video as HTMLVideoElement, index, timeline, 30, 'camera')
    video.currentTime = 0.09
    expect(at(1)).toBeCloseTo(2.5)
    expect(motionFrameTime(video as HTMLVideoElement, 1, timeline, 30)).toBe(2)
    video.currentTime = 0.07
    expect(at(3)).toBeCloseTo(1.75)
    video.currentTime = 6
    expect(at(0)).toBe(2)
    expect(at(2)).toBe(3)
    video.seeking = true
    expect(at(1)).toBe(1)
  })
  it('uses rate only without sample timing, and holds at a damaged or last sample', () => {
    const video = clip() as HTMLVideoElement
    expect(motionFrameTime(video, 1, null, 30)).toBeCloseTo(1.8)
    for (const timeline of [
      ['0', '40000'],
      ['0', '40000', 'nan'],
      ['0', '40000', '40000'],
    ]) {
      expect(motionFrameTime(video, 1, timeline, 30)).toBe(1)
    }
    expect(motionFrameTime(null, 1, null, 30)).toBe(1)
    expect(motionFrameTime(video, 1, null)).toBe(1)
  })
})

describe('motion refresh', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  function setup() {
    const scope = effectScope()
    const callbacks = new Map<number, FrameRequestCallback>()
    let token = 0
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      callbacks.set(++token, cb)
      return token
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id))
    const paint = vi.fn()
    const video = shallowRef(clip())
    const continuous = ref(true)
    const invalidate = scope.run(() =>
      useMotionPaint({
        video: () => video.value as HTMLVideoElement,
        continuous: () => continuous.value,
        paint,
      }),
    )!
    const tick = () => {
      const next = [...callbacks.values()]
      callbacks.clear()
      for (const cb of next) cb(0)
    }
    return { scope, video, paint, invalidate, tick, continuous, callbacks }
  }
  it('coalesces events, handles a frozen orbit on demand and stops after pause or waiting', () => {
    const { scope, video, paint, invalidate, tick, callbacks } = setup()
    const v = video.value
    invalidate()
    invalidate()
    tick()
    tick()
    expect(paint).toHaveBeenCalledTimes(2)
    v.dispatchEvent(new Event('waiting'))
    tick()
    tick()
    expect(paint).toHaveBeenCalledTimes(3)
    v.dispatchEvent(new Event('playing'))
    tick()
    tick()
    expect(paint).toHaveBeenCalledTimes(5)
    v.paused = true
    v.dispatchEvent(new Event('pause'))
    tick()
    tick()
    v.dispatchEvent(new Event('seeked'))
    tick()
    tick()
    expect(paint).toHaveBeenCalledTimes(7)
    invalidate()
    invalidate()
    tick()
    expect(paint).toHaveBeenCalledTimes(8)
    invalidate()
    invalidate.paintNow()
    expect(paint).toHaveBeenCalledTimes(9)
    expect(callbacks.size).toBe(0)
    scope.stop()
  })
  it('suspends background work and detaches replaced players and disposed views', async () => {
    const { scope, video, paint, invalidate, tick, callbacks, continuous } = setup()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    invalidate()
    tick()
    expect(paint).not.toHaveBeenCalled()
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    tick()
    expect(callbacks.size).toBe(1)
    const old = video.value
    video.value = clip()
    continuous.value = false
    await nextTick()
    tick()
    old.dispatchEvent(new Event('playing'))
    expect(callbacks.size).toBe(0)
    continuous.value = true
    await nextTick()
    tick()
    expect(callbacks.size).toBe(1)
    scope.stop()
    video.value.dispatchEvent(new Event('playing'))
    invalidate()
    expect(callbacks.size).toBe(0)
  })
})
