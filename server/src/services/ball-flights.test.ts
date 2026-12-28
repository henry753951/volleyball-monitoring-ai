import { describe, expect, it } from 'vitest'
import type { BallPath } from '@volleyball-monitoring/contracts'
import { flightsOf, matchFlights } from './ball-flights.js'

const hit = (id: string, key: string, seconds: number) => ({
  id,
  rally_id: 'r',
  analysis_run_id: 'run',
  action_key: key,
  anchor_time_us: String(seconds * 1_000_000),
})
const track: BallPath = {
  points: Array.from({ length: 100 }, (_, index) => [
    index / 32,
    index / 8,
    4,
    Math.max(0, 3 - Math.max(0, index - 64) / 8),
  ]),
  whole: false,
  landing: null,
}

describe('the flights of a match', () => {
  it('ends at the next touch, or where the ball is down', () => {
    const [serve, spike] = flightsOf(
      [hit('s', 'serve', 0), hit('x', 'set', 1), hit('a', 'spike', 1.5)],
      track,
    )
    expect(serve!.id).toBe('s')
    expect(serve!.points.at(-1)![0]).toBeLessThanOrEqual(1.03)
    expect(spike!.id).toBe('a')
    expect(spike!.points.at(-1)![3]).toBeLessThanOrEqual(0.25)
    expect(serve!.points.length).toBeLessThan(20)
  })
  it('ends where the engine says that the ball came down', () => {
    const landing = { at: 2.2, along: 8.8, across: 4, seen: true }
    const [spike] = flightsOf([hit('a', 'spike', 1.5)], { ...track, landing, whole: true })
    expect(spike!.points.at(-1)![0]).toBeCloseTo(2.2, 1)
  })
  it('leaves out a rally that cannot be read', async () => {
    expect(
      await matchFlights([hit('s', 'serve', 0)], () => Promise.reject(new Error('gone'))),
    ).toEqual([])
    expect(await matchFlights([hit('s', 'serve', 0)], async () => track)).toHaveLength(1)
  })
})
