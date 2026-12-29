import { describe, expect, it } from 'vitest'
import { FLASH_S, hallMoment, POINT_S, type HallCue } from './show'

const cues: HallCue[] = [
  { at: 1, side: 'left', spot: { x: -9, y: 0 }, kmh: 120 },
  { at: 2, side: 'right', spot: { x: 5, y: 2 }, kmh: null },
  { at: 5, side: 'left', spot: { x: 7, y: -3 }, kmh: null, point: true },
]
const at = (seconds: number, fps = 50) => hallMoment({ fps, cues }, seconds * fps)

describe('what the hall answers', () => {
  it('is quiet before the first touch', () => {
    expect(at(0.9)).toEqual({ flash: null, point: null, ripples: [] })
  })
  it('sends a flash the way of a hard ball', () => {
    expect(at(2.1).flash).toMatchObject({ side: 'left', x: 0, way: 1, power: 1 })
    expect(at(1 + FLASH_S + 0.1).flash).toBeNull()
  })
  it('lights the floor where it was touched, in the metres of the hall', () => {
    expect(at(2.1).ripples.at(-1)).toMatchObject({ x: 14, z: 2.5, side: 'right', strong: false })
  })
  it('gives the lamps to the winner and takes them back', () => {
    expect(at(5.4).point).toMatchObject({ side: 'left', strength: 1, x: 16, z: 7.5 })
    expect(at(5 + POINT_S + 1).point!.strength).toBe(0)
  })
  it('is the same picture at any rate', () => {
    expect(at(5.4, 25)).toEqual(at(5.4, 60))
  })
})
