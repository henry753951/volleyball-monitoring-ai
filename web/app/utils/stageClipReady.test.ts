import { describe, expect, it } from 'vitest'
import { bufferedAhead, clipIsReady } from './stageClipReady'

const clip = { readyState: 4, ahead: 0, length: 20, rate: 0, idle: false }

describe('clipIsReady', () => {
  it('needs more than one frame', () => {
    expect(clipIsReady({ ...clip, readyState: 2, ahead: 20 })).toBe(false)
    expect(clipIsReady({ ...clip, ahead: 0.5, rate: 5 })).toBe(false)
  })
  it('accepts a complete clip, also a short one', () => {
    expect(clipIsReady({ ...clip, ahead: 20 })).toBe(true)
    expect(clipIsReady({ ...clip, length: 2, ahead: 1.95 })).toBe(true)
  })
  it('starts early on a fast line and waits on a slow one', () => {
    expect(clipIsReady({ ...clip, ahead: 3, rate: 2 })).toBe(true)
    expect(clipIsReady({ ...clip, ahead: 3, rate: 0.5 })).toBe(false)
    expect(clipIsReady({ ...clip, ahead: 11.5, rate: 0.5 })).toBe(true)
  })
  it('goes on when the browser does not want to load more', () => {
    expect(clipIsReady({ ...clip, ahead: 4, idle: true })).toBe(true)
  })
})

it('finds the loaded part that belongs to a position', () => {
  const parts = [
    [0, 2],
    [5, 9],
  ]
  const ranges = {
    length: 2,
    start: (index: number) => parts[index]![0]!,
    end: (index: number) => parts[index]![1]!,
  }
  expect(bufferedAhead(ranges, 6)).toBe(3)
  expect(bufferedAhead(ranges, 3)).toBe(0)
})
