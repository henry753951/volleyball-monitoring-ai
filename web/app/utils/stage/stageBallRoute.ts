import type { BallPathLanding } from '@volleyball-monitoring/contracts'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { courtSpot, HALF_LENGTH, HALF_WIDTH, type Spot } from '~/lib/court/courtCamera'
import { hitGroup, type HitGroup } from '../replay/hitColors'
import { replayBallEventKindKey } from '../replay/replayBallEventPresentation'

export interface RouteStop extends Spot {
  /** Seconds from the start of the clip. */
  at: number
  z: number
  /** Not measured: calculated from the places before and after. */
  guessed?: boolean
  /** The kind of hit here; the way after it takes its colour. */
  hit?: HitGroup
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
  /** Where the ball first touched the floor after the last hit; `guessed` when it was lost before. */
  landing: RouteStop | null
  /** How it bounced and rolled on from there. The line ends on the floor, the ball does not. */
  after?: RouteStop[]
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

/*
 * Where the ball comes down. The numbers were chosen on the 114 rallies of a whole match: with them
 * the landings that were measured are found again when their last pictures are hidden.
 */
/** Between two pictures a ball touches the floor unseen; then it is seen to bounce near the floor. */
const BOUNCE = { below: 0.8, falling: -2.5, rising: 1.5 }
/** Pictures on both sides of a place that tell how the ball came and went. */
const SIDE_STEPS = 3
/** A change of speed that no free flight has, in metres per second: somebody or something touched it. */
const TOUCHED = 6
/** A flight that was lost is followed to the floor only this far, and from at least so many places. */
const FOLLOW = { places: 5, from: 8, falling: -1, seconds: 0.3, rms: 0.05, outside: 4 }
const FLOOR_M = 0.2
const NET_MARGIN_M = 0.5
const ANCHOR_LAG_S = 0.2

function canProject(point: RouteStop) {
  return (
    Math.abs(point.x) > NET_MARGIN_M &&
    Math.abs(point.x) <= HALF_LENGTH + FOLLOW.outside &&
    Math.abs(point.y) <= HALF_WIDTH + FOLLOW.outside
  )
}

const speedBetween = (from: RouteStop, to: RouteStop) => {
  const time = to.at - from.at
  return { x: (to.x - from.x) / time, y: (to.y - from.y) / time, z: (to.z - from.z) / time }
}
interface Fall {
  /** The first place on the floor; -1 when the ball was not seen there. */
  down: number
  /** The last place of the flight that was seen without a hole. */
  end: number
  /** The ball was touched on the way, by the net or by somebody who was not seen. */
  touched: boolean
}
/** Follows the ball from the last hit to the floor. After a hole nobody knows what came first. */
function fall(points: readonly RouteStop[], last: number, floorWindow?: number): Fall {
  // A final, unassigned contact can mark the floor itself. Read the approach
  // before that mark so a bounce within one or two frames is not skipped.
  const start = points.findIndex(
    point => point.at >= (floorWindow == null ? last + 0.03 : floorWindow - JOINED_S),
  )
  if (start < 0) return { down: -1, end: -1, touched: false }
  let touched = false
  for (let index = start; index < points.length; index += 1) {
    const point = points[index]!
    if (index > start && point.at - points[index - 1]!.at > JOINED_S)
      return { down: -1, end: index - 1, touched }
    if (point.at < (floorWindow ?? last + 0.1)) continue
    const previous = points[index - 1]
    const before = points[index - 2]
    if (
      point.z <= DOWN_M &&
      previous &&
      before &&
      point.at - before.at <= JOINED_S * 2 &&
      before.z > previous.z &&
      previous.z > point.z &&
      before.z - point.z >= 0.06
    )
      return { down: index, end: index, touched }
    const [from, to] = [points[index - SIDE_STEPS], points[index + SIDE_STEPS]]
    if (index < start + SIDE_STEPS || !from || !to || to.at - from.at > JOINED_S * 3) continue
    const came = speedBetween(from, point)
    const went = speedBetween(point, to)
    // The floor gives back less than it gets and does not turn the ball round; an arm does.
    const bounced =
      point.z <= BOUNCE.below &&
      point.z <= points[index - 1]!.z &&
      point.z <= points[index + 1]!.z &&
      came.z <= BOUNCE.falling &&
      went.z >= BOUNCE.rising &&
      went.z <= -came.z &&
      came.x * went.x + came.y * went.y >= 0
    if (bounced) return { down: index, end: index, touched }
    const between = (to.at - from.at) / 2
    if (Math.hypot(went.x - came.x, went.y - came.y, went.z - came.z + GRAVITY * between) > TOUCHED)
      touched = true
  }
  return { down: -1, end: points.length - 1, touched }
}
/** The rest of a flight that was lost shortly before the floor, by its last places and gravity. */
function rest(flown: readonly RouteStop[]): RouteStop[] {
  const seen = flown.slice(-FOLLOW.from)
  const lost = seen.at(-1)
  if (!lost || lost.z <= DOWN_M || seen.length < FOLLOW.places) return []
  if (seen.some((p, i) => i > 0 && (p.at <= seen[i - 1]!.at || p.at - seen[i - 1]!.at > JOINED_S)))
    return []
  const times = seen.map(point => point.at - lost.at)
  const middle = times.reduce((sum, time) => sum + time, 0) / times.length
  const spread = times.reduce((sum, time) => sum + (time - middle) ** 2, 0)
  let error = 0
  const line = (key: 'x' | 'y' | 'z') => {
    const pull = key === 'z' ? GRAVITY / 2 : 0
    const values = seen.map((point, index) => point[key] + pull * times[index]! ** 2)
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    const speed =
      values.reduce((sum, value, index) => sum + (times[index]! - middle) * (value - mean), 0) /
      spread
    const at = mean - speed * middle
    values.forEach((value, index) => (error += (at + speed * times[index]! - value) ** 2))
    return { at, speed }
  }
  const [x, y, z] = [line('x'), line('y'), line('z')]
  const root = z.speed ** 2 + 2 * GRAVITY * (z.at - FLOOR_M)
  if (root < 0 || z.speed > FOLLOW.falling || Math.sqrt(error / seen.length) > FOLLOW.rms) return []
  const length = Math.max(0.01, (z.speed + Math.sqrt(root)) / GRAVITY)
  const spot = (past: number): RouteStop => ({
    at: lost.at + past,
    x: x.at + x.speed * past,
    y: y.at + y.speed * past,
    z: Math.max(0, z.at + z.speed * past - (GRAVITY / 2) * past ** 2),
    guessed: true,
  })
  const end = spot(length)
  if (
    length > FOLLOW.seconds ||
    // A projection cannot decide whether the ball cleared or hit the net.
    lost.x * end.x <= 0 ||
    !canProject(end)
  )
    return []
  const steps: RouteStop[] = []
  for (let past = FILL_STEP_S; past < length - 0.01; past += FILL_STEP_S) steps.push(spot(past))
  return [...steps, end]
}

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

type Hits = NonNullable<CoachRallyReplay['analysis']>['contact_events']
/** The last hit was a serve or an attack, and the ball is on the other side of the net. */
function fliesOver(hits: Hits, ball: RouteStop) {
  const last = hits.at(-1)
  const stood = last?.actors[0]?.court_pos
  if (!last || !stood) return false
  const kind = replayBallEventKindKey(hits, last)
  return (kind === 'serve' || kind === 'spike') && courtSpot(stood).x * ball.x < 0
}

/** The engine's own way: complete, so nothing is joined or guessed here. */
function wholeRoute(
  points: readonly RouteStop[],
  hits: readonly number[],
  landing: BallPathLanding | null | undefined,
): BallRoute | null {
  const down = landing ? landing.at : Infinity
  const track = points.filter(point => point.at >= hits[0]! - TOSS_S && point.at <= down + 0.001)
  const stops = hits.flatMap(at => {
    const spot = trackSpot(track, at)
    return spot && spot.strength === 1 ? [{ x: spot.x, y: spot.y, z: spot.z, at }] : []
  })
  if (!stops.length || track.length < 2) return null
  return {
    kind: 'space',
    stops,
    track,
    landing: landing
      ? {
          at: landing.at,
          x: landing.along - HALF_LENGTH,
          y: HALF_WIDTH - landing.across,
          z: 0,
          ...(landing.seen ? {} : { guessed: true }),
        }
      : null,
    after: points.filter(point => point.at > down + 0.001),
  }
}

/**
 * The way of the ball over the court, for every picture that shows it. The engine works it out from
 * its 3D model and the film; that way is taken as it is. Only for analyses from before that are the
 * holes filled here, and a serve or an attack that was lost just above the floor on the other side
 * is followed down to it. That says nothing about who won the point.
 */
export function ballRoute(replay: CoachRallyReplay | null): BallRoute | null {
  const route = wayOfBall(replay)
  if (!route) return null
  const events = replay?.analysis?.contact_events ?? []
  const hits = events.map(event => ({
    at: Number(event.anchor_time_us) / 1_000_000,
    hit: hitGroup(replayBallEventKindKey(events, event)),
  }))
  return {
    ...route,
    stops: route.stops.map(stop => {
      const hit = hits.find(item => Math.abs(item.at - stop.at) < 0.001)?.hit
      return hit ? { ...stop, hit } : stop
    }),
  }
}

function wayOfBall(replay: CoachRallyReplay | null): BallRoute | null {
  const analysis = replay?.analysis
  if (!analysis) return null
  const seconds = (time: string) => Number(time) / 1_000_000
  const points = (analysis.ball_track ?? []).map(([at, along, across, z, unseen]): RouteStop => ({
    at,
    x: along - HALF_LENGTH,
    y: HALF_WIDTH - across,
    z: Math.max(0, z),
    ...(unseen ? { guessed: true } : {}),
  }))
  const events = analysis.contact_events.toSorted(
    (a, b) => seconds(a.anchor_time_us) - seconds(b.anchor_time_us),
  )
  const hits = events.map(event => seconds(event.anchor_time_us))
  if (analysis.ball_whole && points.length > 1 && hits.length) {
    const route = wholeRoute(points, hits, analysis.ball_landing)
    if (route) return route
  }
  if (points.length > 1 && hits.length) {
    const first = hits[0]!
    const last = hits.at(-1)!
    const final = events.at(-1)!
    const defended = (final.actors[0]?.association_confidence ?? 0) >= 0.5
    const unassigned = final.ball_event?.kind === 'contact' && !final.ball_event.actor
    const floorWindow = unassigned
      ? Math.max(last - JOINED_S, (hits.at(-2) ?? -Infinity) + 0.03)
      : undefined
    const { down, end, touched } = fall(points, last, floorWindow)
    const lost = down < 0 && end >= 0 && !touched
    let added =
      lost && fliesOver(events, points[end]!)
        ? rest(points.slice(0, end + 1).filter(point => point.at >= last + 0.03))
        : []
    // If the track ends just before the final unassigned mark, fit only
    // the uninterrupted incoming flight of the preceding serve or attack.
    const tail = points.at(-1)!
    if (
      down < 0 &&
      !touched &&
      !added.length &&
      unassigned &&
      !defended &&
      tail.at <= last &&
      last - tail.at <= ANCHOR_LAG_S &&
      tail.z <= 1.2 &&
      canProject(tail) &&
      fliesOver(events.slice(0, -1), tail)
    ) {
      const approach = rest(points.filter(point => point.at > (hits.at(-2) ?? 0) + 0.03))
      if (approach.length && Math.abs(approach.at(-1)!.at - last) <= ANCHOR_LAG_S) added = approach
    }
    const observed = points[down]
    let landing: RouteStop | null = observed ?? added.at(-1) ?? null
    if (observed && observed.z > DOWN_M) {
      // A rebound near a likely defender can be a dig. Without a floor sample
      // the mini court only marks low, uncontested rebounds, as estimates.
      const contested = Math.abs(observed.at - last) <= JOINED_S && defended
      landing =
        canProject(observed) && !contested ? { ...observed, z: FLOOR_M, guessed: true } : null
    }
    // Without a landing the ball is drawn for as long as it was seen, but not when it lies about.
    const until = points.findIndex(point => point.at > last + 0.1 && point.z <= DOWN_M)
    const cut = down >= 0 && landing ? down : added.length ? end : until
    const hands = analysis.contact_events.flatMap(event => {
      const stood = event.actors[0]?.court_pos
      return stood ? [{ ...courtSpot(stood), z: HAND, at: seconds(event.anchor_time_us) }] : []
    })
    const track = filled(
      [...points.slice(0, cut < 0 ? undefined : cut + 1), ...added].filter(
        point => point.at >= first - TOSS_S,
      ),
      hands,
    )
    const stops = hits.flatMap(at => {
      const spot = trackSpot(track, at)
      return spot && spot.strength === 1 ? [{ x: spot.x, y: spot.y, z: spot.z, at }] : []
    })
    if (stops.length && track.length > 1) return { kind: 'space', stops, track, landing }
  }
  const stops = analysis.contact_events
    .flatMap(event => {
      const stood =
        event.actors[0]?.court_pos ?? event.representative_court_positions?.[0]?.court_pos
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
  const { landing, after } = route
  if (landing && after?.length && at > landing.at) return trackSpot([landing, ...after], at)
  if (landing && at > landing.at + FADE_S) return null
  // It fades where it came down; flying on, it would point at another place.
  if (landing && at >= landing.at)
    return {
      x: landing.x,
      y: landing.y,
      z: 0,
      guessed: Boolean(landing.guessed),
      strength: 1 - (at - landing.at) / FADE_S,
    }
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

/** The drawn way between two moments; whatever is lit on it can never lie beside it. */
export function flownBetween(route: BallRoute, from: number, to: number): Required<Spot>[] {
  if (to <= from) return []
  const ends = [ballSpot(route, from), ballSpot(route, to - 0.0001)]
  const way = [
    ends[0],
    ...(route.track ?? []).filter(point => point.at > from && point.at < to),
    ends[1],
  ]
  return way.flatMap(spot => (spot ? [{ x: spot.x, y: spot.y, z: spot.z }] : []))
}

interface Flight {
  /** When it is over: the next touch, or the floor. */
  until: number
  /** The touch and every place measured after it, and when. */
  spots: FlownSpot[]
  at: number[]
  /** With the place where it ends. */
  whole: FlownSpot[]
}
/** A route never changes, so its flights are taken apart once and not for every picture. */
const flightsOf = new WeakMap<BallRoute, Flight[]>()
const endOf = (route: BallRoute, at: number): FlownSpot[] => {
  const end = ballSpot(route, at - 0.0001)
  return end ? [{ x: end.x, y: end.y, z: end.z, guessed: end.guessed }] : []
}
function flights(route: BallRoute) {
  const known = flightsOf.get(route)
  if (known) return known
  const track = route.track ?? []
  const all = route.stops.map((from, index): Flight => {
    const until = route.stops[index + 1]?.at ?? route.landing?.at ?? Infinity
    const first = indexAfter(track, from.at)
    const points = track.slice(first).filter(point => point.at < until)
    const spots = [
      { x: from.x, y: from.y, z: from.z, guessed: false },
      ...points.map(({ x, y, z, guessed }) => ({ x, y, z, guessed: Boolean(guessed) })),
    ]
    return {
      until,
      spots,
      at: [from.at, ...points.map(point => point.at)],
      whole: until === Infinity ? spots : [...spots, ...endOf(route, until)],
    }
  })
  flightsOf.set(route, all)
  return all
}

/** What was flown up to this moment, one list per flight; the last one is the newest. */
export function flownUntil(route: BallRoute, at: number): readonly (readonly FlownSpot[])[] {
  const now = route.stops.findLastIndex(stop => stop.at <= at)
  return flights(route)
    .slice(0, now + 1)
    .map(flight => {
      if (at >= flight.until) return flight.whole
      const later = flight.at.findIndex(time => time >= at)
      const seen = later < 0 ? flight.spots : flight.spots.slice(0, Math.max(1, later))
      return [...seen, ...endOf(route, at)]
    })
}
