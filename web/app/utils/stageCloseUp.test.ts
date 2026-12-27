import { expect, it } from 'vitest'
import { closeUpAt, replayWindow } from './stageCloseUp'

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
