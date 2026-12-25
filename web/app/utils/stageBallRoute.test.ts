import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coachDomain'
import { ballRoute, ballSpot, flownUntil } from './stageBallRoute'

const hit = (seconds: number, x: number) => ({
  anchor_time_us: String(seconds * 1_000_000),
  actors: [{ court_pos: { x, y: 0.5 } }],
  representative_court_positions: [],
})
const replay = (events: unknown[], track: number[][] | null = null) =>
  ({
    analysis: { contact_events: events, ball_track: track },
  }) as unknown as CoachRallyReplay
/** A serve along the middle that is on the floor after two seconds and bounces. */
const serve = Array.from({ length: 31 }, (_, index) => {
  const at = index / 10
  return [at, at * 9, 4.5, at < 2.01 ? 2 - at : at - 2]
})

describe('ballRoute', () => {
  it('draws a rally that is only a serve, until the ball is down', () => {
    const route = ballRoute(replay([hit(0.5, 0)], serve))!
    expect(route.kind).toBe('space')
    expect(route.stops).toHaveLength(1)
    expect(route.landing).toMatchObject({ at: 1.8 })
    expect(ballSpot(route, 1)).toMatchObject({ x: 0, y: 0, z: 1 })
    expect(ballSpot(route, 2.5)).toBeNull()
    expect(flownUntil(route, 1)).toHaveLength(1)
  })
  it('falls back to where the hitters stood', () => {
    const route = ballRoute(replay([hit(2, 1), hit(1, 0)]))!
    expect(route).toMatchObject({ kind: 'floor', track: null })
    expect(ballSpot(route, 1.5)).toMatchObject({ x: 0 })
    expect(ballSpot(route, 2.5)).toBeNull()
    expect(flownUntil(route, 2.5)).toHaveLength(2)
    expect(ballRoute(replay([]))).toBeNull()
    expect(ballRoute(null)).toBeNull()
  })
  it('does not draw over a hole in the track', () => {
    const route = ballRoute(
      replay(
        [hit(0.5, 0)],
        serve.filter(([at]) => at! < 1 || at! > 1.5),
      ),
    )!
    expect(ballSpot(route, 1.2)).toBeNull()
  })
})
