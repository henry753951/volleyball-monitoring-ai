import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coachDomain'
import { ballRoute, ballSpot } from './stageBallRoute'

const hit = (seconds: number, x: number, height?: number) => ({
  anchor_time_us: String(seconds * 1_000_000),
  detection_evidence:
    height === undefined ? null : { ball_3d: { height_m: height, court_pos: { x, y: 0.5 } } },
  actors: [{ court_pos: { x, y: 0.5 } }],
  representative_court_positions: [],
})
const replay = (events: unknown[]) =>
  ({ analysis: { contact_events: events } }) as unknown as CoachRallyReplay

describe('ballRoute', () => {
  it('flies in 3D when most hits were measured', () => {
    const route = ballRoute(replay([hit(1, 0, 2.5), hit(2, 1, 0.5), hit(1.5, 0.5, 1)]))!
    expect(route.kind).toBe('space')
    expect(route.stops.map(stop => stop.at)).toEqual([1, 1.5, 2])
    expect(route.stops[0]).toMatchObject({ x: -9, z: 2.5 })
  })
  it('falls back to where the hitters stood', () => {
    expect(ballRoute(replay([hit(1, 0), hit(2, 1), hit(3, 0, 2)]))?.kind).toBe('floor')
    expect(ballRoute(replay([hit(1, 0)]))).toBeNull()
    expect(ballRoute(null)).toBeNull()
  })
  it('rises and falls between two hits', () => {
    const route = ballRoute(replay([hit(1, 0, 2), hit(2, 1, 2)]))!
    expect(ballSpot(route, 1.5)).toMatchObject({ x: 0, z: 2 + 9.8 / 8 })
    expect(ballSpot(route, 0.5)).toBeNull()
    expect(ballSpot(route, 2.5)).toBeNull()
  })
})
