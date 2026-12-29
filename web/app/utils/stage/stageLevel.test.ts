import { describe, expect, it } from 'vitest'
import { HIGHEST_LEVEL, NO_LOAD, nextLoad } from './stageLevel'
import { createFrameCounter } from './stageMeasure'

const after = (shares: number[], from = NO_LOAD, at = 100_000) =>
  shares.reduce((load, share, index) => nextLoad(load, share, at + index * 5_000), from)

describe('nextLoad', () => {
  it('leaves something out after two busy windows, not after one', () => {
    expect(after([0.2]).level).toBe(0)
    expect(after([0.2, 0, 0.2]).level).toBe(0)
    expect(after([0.2, 0.2]).level).toBe(1)
    expect(after(Array.from({ length: 40 }, () => 0.5)).level).toBe(HIGHEST_LEVEL)
  })
  it('takes it back slowly', () => {
    const busy = after([0.2, 0.2, 0.2, 0.2])
    expect(busy.level).toBe(2)
    const calm = after(
      Array.from({ length: 6 }, () => 0),
      busy,
      200_000,
    )
    expect(calm.level).toBe(1)
    // At most one step a minute.
    expect(
      after(
        Array.from({ length: 6 }, () => 0),
        calm,
        230_000,
      ).level,
    ).toBe(1)
  })
})

it('counts frames and those that came late', () => {
  const counter = createFrameCounter()
  counter.second(1_000)
  for (let at = 1_000; at <= 2_000; at += 20) if (at !== 1_500 && at !== 1_520) counter.frame(at)
  expect(counter.second(2_000)).toMatchObject({ fps: 48, late: 1 })
})
