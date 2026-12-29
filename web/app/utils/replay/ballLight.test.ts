import { describe, expect, it, vi } from 'vitest'
import { calmed, drawLight, flashOf, presence, type FlightHit } from './ballLight'
import { HIT_COLORS } from './hitColors'

const hits: FlightHit[] = [
  { at: 1, hit: 'serve' },
  { at: 2, hit: 'set' },
  { at: 3, hit: 'attack' },
  { at: 3.1, hit: 'block' },
]
/** A ball that has flown along a line for a second. */
const flown = Array.from({ length: 31 }, (_, index) => ({
  x: index * 10,
  y: 0,
  ago: 1 - index / 30,
}))
function canvas() {
  const colors = new Set<string>()
  const starts: number[] = []
  const context = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    lineTo: vi.fn(),
    moveTo: (x: number) => starts.push(x),
    stroke: () => colors.add(context.strokeStyle),
    strokeStyle: '',
  }
  return { context: context as unknown as CanvasRenderingContext2D, colors, starts }
}

describe('the light on the ball', () => {
  it('has the colour of the hit and runs out behind the ball', () => {
    const { context, colors, starts } = canvas()
    drawLight(context, flown, 'attack', { size: 10 })
    expect(colors).toContain(HIT_COLORS.attack)
    // Only the last half second is lit, and no two strokes end at the same place.
    expect(Math.min(...starts)).toBeGreaterThan(130)
    expect(new Set(starts.map(Math.round)).size).toBeGreaterThan(6)
  })

  it('burns longer where a speed was measured, and is out when the ball is long gone', () => {
    const [plain, hot, gone] = [canvas(), canvas(), canvas()]
    drawLight(plain.context, flown, 'attack', { size: 10 })
    drawLight(hot.context, flown, 'attack', { size: 10, heat: 1 })
    expect(Math.min(...hot.starts)).toBeLessThan(Math.min(...plain.starts))
    const later = flown.map(spot => ({ ...spot, ago: spot.ago + 2 }))
    drawLight(gone.context, later, 'attack', { size: 10 })
    expect(gone.colors.size).toBe(0)
  })

  it('lets a flight fade without a jump, however quickly hits follow', () => {
    for (let now = 0.9; now < 4.5; now += 1 / 120)
      for (const index of [0, 1, 2, 3])
        expect(
          Math.abs(presence(hits, index, now) - presence(hits, index, now + 1 / 120)),
        ).toBeLessThan(0.03)
    expect(calmed(hits, 0, 1.9)).toBe(0)
    expect(presence(hits, 0, 9)).toBeCloseTo(0.14)
    expect(presence(hits, 3, 9)).toBe(1)
  })

  it('flashes at a serve, an attack and a block only', () => {
    expect(flashOf(hits[2], 3)).toBe(0)
    expect(flashOf(hits[1], 2)).toBeUndefined()
    expect(flashOf(undefined, 2)).toBeUndefined()
  })
})
