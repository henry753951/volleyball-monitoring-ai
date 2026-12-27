import { expect, it, vi } from 'vitest'
import { closeUpAt, replayWindow, startBlockTempo } from './stageCloseUp'

it('places contact at the midpoint even when the edit is asymmetric', () => {
  const hit = { trackId: 1, hitFrame: 60, seconds: 2 }
  expect(closeUpAt(hit, 1.6, 1.7, 2.45)).toBeNull()
  expect(closeUpAt(hit, 1.7, 1.7, 2.45)?.progress).toBe(0)
  expect(closeUpAt(hit, 1.85, 1.7, 2.45)?.progress).toBeCloseTo(0.25)
  expect(closeUpAt(hit, 2, 1.7, 2.45)?.progress).toBe(0.5)
  expect(closeUpAt(hit, 2.45, 1.7, 2.45)?.progress).toBe(1)
  expect(closeUpAt(hit, 2.5, 1.7, 2.45)).toBeNull()
})
it('never seeks outside a known rally clip', () => {
  const hit = { trackId: 0, hitFrame: 12, seconds: 0.4 }
  expect(replayWindow(hit, 1)).toEqual({ ...hit, start: 0, end: 1 })
  expect(replayWindow(hit, NaN)).toBeNull()
  expect(replayWindow(hit, 0.2)).toBeNull()
  expect(replayWindow(null, 4)).toBeNull()
})

it('trims both reel and rally close-ups to usable tracking frames', () => {
  const bounds = { start: 3.9, end: 4.15 }
  const hit = { seconds: 4, hitFrame: 120, trackId: 0, bounds }
  expect(replayWindow(hit, 9)).toMatchObject(bounds)
  expect(closeUpAt(hit, 3.89, 3.7, 4.45)).toBeNull()
  expect(closeUpAt(hit, 3.9, 3.7, 4.45)?.progress).toBe(0)
  expect(closeUpAt(hit, 4.15, 3.7, 4.45)?.progress).toBe(1)
  expect(closeUpAt(hit, 4.2, 3.7, 4.45)).toBeNull()
})

it('retains the same flight across the edit including a long landing tail', () => {
  const hit = {
    trackId: 4,
    hitFrame: 120,
    seconds: 4,
    flightEndFrame: 168,
    landed: true,
    bounds: { start: 2.65, end: 6.2 },
  }
  expect(replayWindow(hit, 10)).toMatchObject({ start: 2.65, end: 6.2 })
  expect(closeUpAt(hit, 5.6, 2.65, 6.2)).toMatchObject({
    trackId: 4,
    hitFrame: 120,
    flightEndFrame: 168,
    landed: true,
  })
})

it('paces a two-frame block once and returns the director’s own rate', () => {
  vi.useFakeTimers()
  try {
    const video = document.createElement('video')
    video.currentTime = 1
    video.playbackRate = 0.4
    const hit = {
      seconds: 1,
      hitFrame: 60,
      trackId: 1,
      block: { frame: 62, seconds: 62 / 60, trackId: 3 },
    }
    const stop = startBlockTempo(video, hit)
    expect(video.playbackRate).toBeCloseTo(2 / 60 / 0.32)
    video.currentTime = 1.055
    vi.advanceTimersByTime(19)
    expect(video.playbackRate).toBeGreaterThan(0.11)
    expect(video.playbackRate).toBeLessThan(0.4)
    video.currentTime = 1.1
    vi.advanceTimersByTime(17)
    expect(video.playbackRate).toBe(0.4)
    stop?.()
    video.currentTime = 1
    const cancel = startBlockTempo(video, hit)
    video.playbackRate = 0.25
    cancel?.()
    expect(video.playbackRate).toBe(0.25)
    expect(
      startBlockTempo(video, { ...hit, block: { ...hit.block, frame: 78, seconds: 1.3 } }),
    ).toBeUndefined()
    expect(video.playbackRate).toBe(0.25)
  } finally {
    vi.useRealTimers()
  }
})
