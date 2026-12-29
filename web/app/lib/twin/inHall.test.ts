import { describe, expect, it } from 'vitest'
import type { MotionMedia } from '~/utils/replay/motionLayers'
import { inHall } from './inHall'

const film = (counts: number[]) =>
  ({
    frames: counts.map(count => ({
      people: Array.from({ length: count }, () => ({ ground: [3, 3, 0] })),
    })),
  }) as unknown as MotionMedia
const of = (count: number, length: number) => Array.from({ length }, () => count)

describe('pictures for the virtual hall', () => {
  it('does not flash up between two close-ups', () => {
    const media = film([...of(12, 100), ...of(0, 20), ...of(5, 10), ...of(0, 30), ...of(2, 40)])
    expect(inHall(media, 50, 25)).toBe(true)
    for (const index of [110, 125, 140, 170]) expect(inHall(media, index, 25)).toBe(false)
  })
  it('stays while everybody is lost for a moment', () => {
    expect(inHall(film([...of(12, 60), ...of(0, 5), ...of(12, 60)]), 62, 25)).toBe(true)
  })
  it('comes back for a real view of the court', () => {
    expect(inHall(film([...of(12, 100), ...of(0, 20), ...of(8, 60)]), 150, 25)).toBe(true)
  })
})
