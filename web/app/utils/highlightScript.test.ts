import { describe, expect, it } from 'vitest'
import { HOLD_MS, planHighlight, highlightTime, tempoAt } from './highlightScript'

const rates = { slow: 0.4, real: 1 }

describe('the script of a highlight', () => {
  it('starts at the set, or about a second before the hit, but never outside the film', () => {
    expect(planHighlight({ hit: 5, set: 3.8, dead: 6, film: 9 }).start).toBeCloseTo(3.6)
    expect(planHighlight({ hit: 5, set: 1, dead: 6, film: 9 }).start).toBeCloseTo(3.3)
    expect(planHighlight({ hit: 5, set: 4.8, dead: 6, film: 9 }).start).toBe(4)
    expect(planHighlight({ hit: 5, dead: 6, film: 9 }).start).toBe(4)
    expect(planHighlight({ hit: 0.1, dead: 2, film: 9 })).toMatchObject({
      start: 0,
      slow: 0,
      twin: 0,
    })
  })
  it('goes on until the ball is dead and a little longer, or to the end of the film', () => {
    expect(planHighlight({ hit: 5, dead: 6.5, film: 9 }).end).toBeCloseTo(7.7)
    expect(planHighlight({ hit: 5, dead: 6.5, film: 6.8 })).toMatchObject({ dead: 6.5, end: 6.8 })
    const short = planHighlight({ hit: 5, block: 5.1, dead: 7, film: 5.3 })
    expect(short.end).toBe(5.3)
    expect(short.back).toBeCloseTo(5.2)
  })
  it('holds only the contact that decides', () => {
    const at = { hit: 5, block: 5.1, dead: 6, film: 9 }
    expect(planHighlight(at).decide).toBe(5)
    expect(planHighlight({ ...at, blockWins: true }).decide).toBe(5.1)
    expect(planHighlight({ hit: 5, dead: 6, film: 9 })).toMatchObject({ last: 5, decide: 5 })
  })
  it('slows down before the hit, more from the spike to its block, and is back at full speed', () => {
    const script = planHighlight({ hit: 5, block: 5.05, dead: 6, film: 9 })
    const at = (seconds: number) => tempoAt(script, seconds, rates)
    expect(at(4.5)).toBe(1)
    expect(at(4.8)).toBe(0.4)
    expect(at(5.03)).toBeCloseTo(0.1)
    expect(at(5.2)).toBe(0.4)
    expect(at(6)).toBe(1)
    for (let t = script.start; t < script.end; t += 1 / 60) expect(at(t)).toBeGreaterThan(0.0625)
    // Whoever watches slowly never sees a highlight run faster than that.
    expect(tempoAt(script, 4.5, { slow: 0.4, real: 0.25 })).toBe(0.25)
    expect(tempoAt(script, 4.8, { slow: 0.4, real: 0.25 })).toBe(0.25)
    expect(tempoAt(script, 4.5, { slow: 0.4, real: 2 })).toBe(1)
  })
  it('counts the time of the show without a step, with the hold in the middle', () => {
    const script = planHighlight({ hit: 5, block: 5.1, blockWins: true, dead: 6, film: 9 })
    const { decide } = script
    expect(highlightTime(script, script.start)).toBe(0)
    expect(highlightTime(script, decide, 1) - highlightTime(script, decide, 0)).toBeCloseTo(
      HOLD_MS / 1_000,
    )
    let before = 0
    for (let at = script.start; at < decide; at += 0.005) {
      const now = highlightTime(script, at)
      expect(now).toBeGreaterThanOrEqual(before)
      expect(now - before).toBeLessThan(0.04)
      before = now
    }
    expect(highlightTime(script, script.end)).toBeGreaterThan(5)
    expect(highlightTime(script, script.end)).toBeLessThan(8)
  })
})
