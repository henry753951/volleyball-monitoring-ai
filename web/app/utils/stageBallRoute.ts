import type { CoachRallyReplay } from '~/lib/coachDomain'
import { courtSpot, HALF_LENGTH, HALF_WIDTH, type Spot } from '~/lib/courtCamera'

export interface RouteStop extends Spot {
  /** Seconds from the start of the clip. */
  at: number
  z: number
  /** Not measured: calculated from the places before and after. */
  guessed?: boolean
}
/** Where the ball is drawn, and how clearly: it fades where it is lost. */
export interface BallPlace extends Required<Spot> {
  guessed: boolean
  strength: number
}
export interface FlownSpot extends Required<Spot> {
  guessed: boolean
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
/** Measured places this close together are simply joined. */
const JOINED_S = 0.12
/** A hole up to this long is filled with a free flight; over a longer one nobody knows the way. */
export const FILLED_S = 1.6
const FILL_STEP_S = 1 / 30
/** Where the track ends the ball flies on and fades, so it never hangs in the air. */
export const FADE_S = 0.35
const GRAVITY = 9.81

/** A free flight between two places: straight over the court, a parabola in height. */
function flight(from: RouteStop, to: RouteStop, at: number): RouteStop {
  const length = to.at - from.at
  const past = at - from.at
  const share = past / length
  return {
    at,
    x: from.x + (to.x - from.x) * share,
    y: from.y + (to.y - from.y) * share,
    z: Math.max(0, from.z + (to.z - from.z) * share + (GRAVITY / 2) * past * (length - past)),
    guessed: true,
  }
}

/**
 * Fills the short holes in the track. A hit inside a hole bends the way, so the ball goes by the
 * hands of the hitter there.
 */
function filled(track: readonly RouteStop[], hits: readonly RouteStop[]): RouteStop[] {
  return track.flatMap((from, index) => {
    const to = track[index + 1]
    if (!to || to.at - from.at <= JOINED_S || to.at - from.at > FILLED_S) return [from]
    const inside = hits.filter(hit => hit.at > from.at + 0.05 && hit.at < to.at - 0.05)
    const corners = [from, ...inside.map(hit => ({ ...hit, guessed: true })), to]
    const added = corners.slice(0, -1).flatMap((start, corner) => {
      const end = corners[corner + 1]!
      const spots = corner ? [start] : []
      for (let at = start.at + FILL_STEP_S; at < end.at - 0.01; at += FILL_STEP_S)
        spots.push(flight(start, end, at))
      return spots
    })
    return [from, ...added]
  })
}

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
    const hands = analysis.contact_events.flatMap(event => {
      const stood = event.actors[0]?.court_pos
      return stood ? [{ ...courtSpot(stood), z: HAND, at: seconds(event.anchor_time_us) }] : []
    })
    const track = filled(
      points.slice(0, down < 0 ? undefined : down + 1).filter(point => point.at >= first - TOSS_S),
      hands,
    )
    const stops = hits.flatMap(at => {
      const spot = trackSpot(track, at)
      return spot && spot.strength === 1 ? [{ x: spot.x, y: spot.y, z: spot.z, at }] : []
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

function between(from: RouteStop, to: RouteStop, at: number): BallPlace {
  const share = to.at > from.at ? (at - from.at) / (to.at - from.at) : 0
  const mix = (key: 'x' | 'y' | 'z') => from[key] + (to[key] - from[key]) * share
  return {
    x: mix('x'),
    y: mix('y'),
    z: mix('z'),
    guessed: Boolean(from.guessed || to.guessed),
    strength: 1,
  }
}

function indexAfter(track: readonly RouteStop[], at: number) {
  let low = 0
  let high = track.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (track[middle]!.at <= at) low = middle + 1
    else high = middle
  }
  return low
}
function trackSpot(track: readonly RouteStop[], at: number): BallPlace | null {
  const next = indexAfter(track, at)
  const [from, to] = [track[next - 1], track[next]]
  if (!from) return null
  if (to && to.at - from.at <= JOINED_S) return between(from, to, at)
  // Nothing is known from here on: the ball goes on the way it flew and fades.
  const lost = at - from.at
  if (lost >= FADE_S) return null
  const before = track[Math.max(0, next - 4)]!
  const time = from.at - before.at
  const speed = (key: 'x' | 'y' | 'z') => (time > 0 ? (from[key] - before[key]) / time : 0)
  return {
    x: from.x + speed('x') * lost,
    y: from.y + speed('y') * lost,
    z: Math.max(0, from.z + speed('z') * lost - (GRAVITY / 2) * lost * lost),
    guessed: true,
    strength: 1 - lost / FADE_S,
  }
}

/** Null while nothing is known about the ball. */
export function ballSpot(route: BallRoute, at: number): BallPlace | null {
  if (route.landing && at > route.landing.at + FADE_S) return null
  if (route.track) return trackSpot(route.track, at)
  const index = route.stops.findLastIndex(stop => stop.at <= at)
  const [from, to] = [route.stops[index], route.stops[index + 1]]
  return from && to ? between(from, to, at) : null
}

/** How clearly the newest flight is drawn: it goes with the ball when that is lost. */
export function lineStrength(route: BallRoute, at: number) {
  if (!route.track) return 1
  const from = route.track[indexAfter(route.track, at) - 1]
  return from ? Math.max(0, 1 - Math.max(0, at - from.at - JOINED_S) / (FADE_S * 3)) : 1
}

/** What was flown up to this moment, one list per flight; the last one is the newest. */
export function flownUntil(route: BallRoute, at: number): FlownSpot[][] {
  const now = route.stops.findLastIndex(stop => stop.at <= at)
  const flights: FlownSpot[][] = []
  for (let index = 0; index <= now; index += 1) {
    const from = route.stops[index]!
    const until = Math.min(at, route.stops[index + 1]?.at ?? Infinity)
    const spots: FlownSpot[] = [{ x: from.x, y: from.y, z: from.z, guessed: false }]
    for (const point of route.track ?? [])
      if (point.at > from.at && point.at < until)
        spots.push({ x: point.x, y: point.y, z: point.z, guessed: Boolean(point.guessed) })
    const end = ballSpot(route, until - 0.0001)
    if (end) spots.push({ x: end.x, y: end.y, z: end.z, guessed: end.guessed })
    flights.push(spots)
  }
  return flights
}
