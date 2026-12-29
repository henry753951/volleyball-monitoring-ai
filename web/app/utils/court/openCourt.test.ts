import { describe, expect, it } from 'vitest'
import { OPEN_S, openCourt } from './ballCourtDrawing'

const camera = { turn: 0, height: 30, distance: 30, screenX: 960, screenY: 540, light: 1 }
const width = (clock: number) => {
  const { project } = openCourt(camera, clock)
  return project({ x: 9, y: 0 })!.x - project({ x: -9, y: 0 })!.x
}

describe('a court that comes on', () => {
  it('is rolled out from the net and then stands still', () => {
    expect(width(0)).toBeCloseTo(0)
    expect(width(OPEN_S / 4)).toBeGreaterThan(0)
    expect(width(OPEN_S / 2)).toBeGreaterThan(width(OPEN_S / 4))
    expect(width(OPEN_S)).toBeCloseTo(width(OPEN_S * 9))
  })
})
