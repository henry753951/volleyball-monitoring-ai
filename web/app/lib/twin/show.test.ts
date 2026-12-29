import { describe, expect, it } from 'vitest'
import { hallMoment, POINT_S, WORDS_S, type HallCue } from './show'

const cues: HallCue[] = [
  { at: 1, side: 'left', spot: { x: -9, y: 0 }, words: '發球 120 km/h' },
  { at: 2, side: 'right', spot: { x: 5, y: 2 }, words: null },
  { at: 5, side: 'left', spot: { x: 7, y: -3 }, words: '得分', point: true },
]
const at = (seconds: number, fps = 50) => hallMoment({ fps, cues }, seconds * fps)

describe('what the hall answers', () => {
  it('is quiet before the first touch', () => {
    expect(at(0.9)).toEqual({ words: null, point: null, ripples: [] })
  })
  it('keeps a speed for a moment, also after the next touch', () => {
    expect(at(2.1).words).toMatchObject({ text: '發球 120 km/h', side: 'left' })
    expect(at(1 + WORDS_S + 0.1).words).toBeNull()
  })
  it('lights the floor where it was touched, in the metres of the hall', () => {
    expect(at(2.1).ripples.at(-1)).toMatchObject({ x: 14, z: 2.5, side: 'right', strong: false })
  })
  it('gives the lamps to the winner and takes them back', () => {
    expect(at(5.4).point).toEqual({ side: 'left', strength: 1 })
    expect(at(5 + POINT_S + 1).point!.strength).toBe(0)
  })
  it('is the same picture at any rate', () => {
    expect(at(5.4, 25)).toEqual(at(5.4, 60))
  })
})
