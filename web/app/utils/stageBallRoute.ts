import type { CoachRallyReplay } from '~/lib/coachDomain'
import { courtSpot, type Spot } from '~/lib/courtCamera'

export interface RouteStop extends Spot {
  /** Seconds from the start of the clip. */
  at: number
  z: number
}
export interface BallRoute {
  /** `space`: the ball was measured in 3D. `floor`: only where the hitters stood is known. */
  kind: 'space' | 'floor'
  stops: RouteStop[]
}

const GRAVITY = 9.8
const HAND = 2
/** With fewer measured hits the heights would mostly be made up. */
const MOSTLY = 0.6

/** The way of the ball over the court, from hit to hit. */
export function ballRoute(replay: CoachRallyReplay | null): BallRoute | null {
  const events = replay?.analysis?.contact_events ?? []
  const all = events.map(event => {
    const ball = (
      event.detection_evidence as {
        ball_3d?: { height_m?: number; court_pos?: { x: number; y: number } | null }
      } | null
    )?.ball_3d
    const at = Number(event.anchor_time_us) / 1_000_000
    const stood =
      event.actors[0]?.court_pos ?? event.representative_court_positions[0]?.court_pos ?? null
    return {
      space:
        ball?.court_pos && typeof ball.height_m === 'number'
          ? { ...courtSpot(ball.court_pos), z: ball.height_m, at }
          : null,
      floor: stood ? { ...courtSpot(stood), z: HAND, at } : null,
    }
  })
  const pick = (key: 'space' | 'floor') =>
    all
      .flatMap(item => (item[key] ? [item[key]] : []))
      .toSorted((left, right) => left.at - right.at)
  const space = pick('space')
  if (space.length >= 2 && space.length >= all.length * MOSTLY)
    return { kind: 'space', stops: space }
  const floor = pick('floor')
  return floor.length >= 2 ? { kind: 'floor', stops: floor } : null
}

/** Between two hits the ball falls freely. Null before the first and after the last hit. */
export function ballSpot(route: BallRoute, at: number): Required<Spot> | null {
  const index = route.stops.findLastIndex(stop => stop.at <= at)
  const from = route.stops[index]
  const to = route.stops[index + 1]
  if (!from || !to) return null
  const time = to.at - from.at
  const share = time > 0 ? (at - from.at) / time : 1
  const mix = (key: 'x' | 'y' | 'z') => from[key] + (to[key] - from[key]) * share
  return {
    x: mix('x'),
    y: mix('y'),
    z: Math.max(0.1, mix('z') + (GRAVITY * time * time * share * (1 - share)) / 2),
  }
}
