import { describe, expect, it } from 'vitest'
import { COURT_LINE_PATHS, resolveVideoContentRect } from './videoContentRect'

describe('resolveVideoContentRect', () => {
  it('centres a 16:9 video horizontally in a wider player', () => {
    const rect = resolveVideoContentRect({ x: 0, y: 0, width: 1200, height: 500 }, 1920, 1080)
    expect(rect.x).toBeCloseTo(155.556, 3)
    expect(rect.y).toBe(0)
    expect(rect.width).toBeCloseTo(888.889, 3)
    expect(rect.height).toBe(500)
  })

  it('centres a 16:9 video vertically in a square player', () => {
    expect(resolveVideoContentRect({ x: 0, y: 0, width: 800, height: 800 }, 1920, 1080)).toEqual({
      x: 0,
      y: 175,
      width: 800,
      height: 450,
    })
  })

  it('uses the full player until intrinsic video dimensions are known', () => {
    expect(resolveVideoContentRect({ x: 0, y: 0, width: 800, height: 450 }, 0, 0)).toEqual({
      x: 0,
      y: 0,
      width: 800,
      height: 450,
    })
  })
})

it('draws the court along the edge order of the provider', () => {
  expect(COURT_LINE_PATHS).toHaveLength(13)
  expect(COURT_LINE_PATHS[0]).toEqual([0, 10, 11, 12, 13, 14, 1])
  expect(COURT_LINE_PATHS[9]).toEqual([9, 55, 56, 57, 58, 59, 0])
  expect(COURT_LINE_PATHS.slice(-3)).toEqual([
    [1, 8],
    [2, 7],
    [3, 6],
  ])
})
