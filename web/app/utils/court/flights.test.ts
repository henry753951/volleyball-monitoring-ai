import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { averageKmh, fastest, fromOwnSide, matchFlights, startOf } from './flights'

const hit = (
  id: string,
  key: string,
  at: number,
  team: string,
  start: { x: number; y: number },
  more = {},
) => ({
  id,
  rally_id: 'r',
  action_key: key,
  anchor_time_us: String(at * 1_000_000),
  team_id: team,
  route_start: start,
  ball_3d: { height_m: 3, speed_mps: 20 },
  ...more,
})
const analytics = {
  action_events: [
    hit('dig', 'receive', 1.4, 'a', { x: 0.1, y: 0.5 }),
    hit('serve', 'serve', 0, 'b', { x: 1, y: 0.5 }),
    hit('spike', 'spike', 1, 'b', { x: 0.55, y: 0.5 }, { wins_rally: true }),
  ],
} as unknown as CoachMatchAnalytics
const flights = matchFlights(analytics, [
  {
    id: 'serve',
    points: [
      [0, 18, 4.5, 2.6],
      [0.5, 9, 4.5, 3],
      [0.9, 2, 4.5, 1],
    ],
  },
  {
    id: 'spike',
    points: [
      [1, 9.9, 4.5, 2.8],
      [1.2, 6, 4.5, 1.8],
      [1.4, 2, 4.5, 0.8],
    ],
  },
])

describe('all balls of a match', () => {
  it('knows the hit, its way and its speed', () => {
    expect(flights.map(item => [item.id, item.kmh, item.won])).toEqual([
      ['serve', 72, false],
      ['spike', 75, true],
    ])
    expect(flights[0]!.points[0]).toEqual({ at: 0, x: 9, y: 0, z: 2.6 })
    expect(fastest(flights, 'spike')).toHaveLength(1)
    expect(averageKmh(flights)).toBe(74)
  })
  it('lets every team hit from its own side', () => {
    expect(fromOwnSide(flights[0]!, 'a').points[0]!.x).toBe(9)
    expect(fromOwnSide(flights[0]!, 'b').points[0]!.x).toBe(-9)
  })
  it('shows hundreds in the same time as a few dozen', () => {
    expect(startOf(299, 300)).toBeLessThan(9)
    expect(startOf(1, 4)).toBeCloseTo(0.35)
  })
})
