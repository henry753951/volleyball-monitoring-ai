import type { CoachRallyReplay } from '~/lib/coachDomain'
import { courtSpot, HALF_LENGTH, HALF_WIDTH, type Spot } from '~/lib/courtCamera'

export interface RouteStop extends Spot {
  /** Seconds from the start of the clip. */
  at: number
  z: number
}
export interface BallRoute {
  /** `space`: the ball was measured in 3D. `floor`: only where the hitters stood is known. */
  kind: 'space' | 'floor'
  /** The hits. */
  stops: RouteStop[]
  /** Every measured place of the ball, from just before the first hit until it is down. */
  track: RouteStop[] | null
  /** Where the ball touched the floor after the last hit. */
  landing: RouteStop | null
}

const HAND = 2
const TOSS_S = 0.4
/** The middle of a ball that lies on the floor, with some room for the estimate. */
const DOWN_M = 0.25
/** A longer hole in the track is not drawn over. */
const HOLE_S = 0.35

/** The way of the ball over the court. */
export function ballRoute(replay: CoachRallyReplay | null): BallRoute | null {
  const analysis = replay?.analysis
  if (!analysis) return null
  const seconds = (time: string) => Number(time) / 1_000_000
  const points = (analysis.ball_track ?? []).map(([at, along, across, z]) => ({
    at,
    x: along - HALF_LENGTH,
    y: HALF_WIDTH - across,
    z: Math.max(0, z),
  }))
  const hits = analysis.contact_events
    .map(event => seconds(event.anchor_time_us))
    .toSorted((left, right) => left - right)
  if (points.length > 1 && hits.length) {
    const first = hits[0]!
    const last = hits.at(-1)!
    const down = points.findIndex(point => point.at > last + 0.1 && point.z <= DOWN_M)
    const track = points
      .slice(0, down < 0 ? undefined : down + 1)
      .filter(point => point.at >= first - TOSS_S)
    const stops = hits.flatMap(at => {
      const spot = trackSpot(track, at)
      return spot ? [{ ...spot, at }] : []
    })
    if (stops.length && track.length > 1)
      return { kind: 'space', stops, track, landing: down < 0 ? null : points[down]! }
  }
  const stops = analysis.contact_events
    .flatMap(event => {
      const stood = event.actors[0]?.court_pos ?? event.representative_court_positions[0]?.court_pos
      return stood ? [{ ...courtSpot(stood), z: HAND, at: seconds(event.anchor_time_us) }] : []
    })
    .toSorted((left, right) => left.at - right.at)
  return stops.length ? { kind: 'floor', stops, track: null, landing: null } : null
}

function between(from: RouteStop, to: RouteStop, at: number): Required<Spot> {
  const share = to.at > from.at ? (at - from.at) / (to.at - from.at) : 0
  const mix = (key: 'x' | 'y' | 'z') => from[key] + (to[key] - from[key]) * share
  return { x: mix('x'), y: mix('y'), z: mix('z') }
}

function trackSpot(track: readonly RouteStop[], at: number) {
  let low = 0
  let high = track.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (track[middle]!.at <= at) low = middle + 1
    else high = middle
  }
  const [from, to] = [track[low - 1], track[low]]
  if (from && !to && at - from.at < 0.05) return between(from, from, at)
  if (!from || !to || to.at - from.at > HOLE_S) return null
  return between(from, to, at)
}

/** Null while nothing is known about the ball. */
export function ballSpot(route: BallRoute, at: number): Required<Spot> | null {
  if (route.track) return trackSpot(route.track, at)
  const index = route.stops.findLastIndex(stop => stop.at <= at)
  const [from, to] = [route.stops[index], route.stops[index + 1]]
  return from && to ? between(from, to, at) : null
}

/** What was flown up to this moment, one list per flight; the last one is the newest. */
export function flownUntil(route: BallRoute, at: number): Required<Spot>[][] {
  const now = route.stops.findLastIndex(stop => stop.at <= at)
  const flights: Required<Spot>[][] = []
  for (let index = 0; index <= now; index += 1) {
    const from = route.stops[index]!
    const until = Math.min(at, route.stops[index + 1]?.at ?? Infinity)
    const spots: Required<Spot>[] = [{ x: from.x, y: from.y, z: from.z }]
    for (const point of route.track ?? [])
      if (point.at > from.at && point.at < until) spots.push({ x: point.x, y: point.y, z: point.z })
    const end = ballSpot(route, until - 0.0001)
    if (end) spots.push(end)
    flights.push(spots)
  }
  return flights
}
