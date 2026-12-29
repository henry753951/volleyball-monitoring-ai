import type { BallRoute } from '~/utils/stage/stageBallRoute'
import { HALF_LENGTH, HALF_WIDTH, NET_TOP, projector, type CourtCamera } from './courtCamera'

/** Where somebody looks at the court from. */
export interface Orbit {
  turn: number
  height: number
  zoom: number
}
export type OrbitName = 'back' | 'side'
export const ORBITS: Record<OrbitName, Orbit> = {
  back: { turn: -83, height: 34, zoom: 1 },
  side: { turn: 0, height: 26, zoom: 1 },
}
const LOWEST = 4
const HIGHEST = 89.9
const DEGREES_PER_PIXEL = 0.4

/** A finger or the mouse moved: the court turns with it, like something held in the hand. */
export function turnOrbit(orbit: Orbit, dx: number, dy: number): Orbit {
  return {
    ...orbit,
    turn: ((orbit.turn - dx * DEGREES_PER_PIXEL + 540) % 360) - 180,
    height: Math.min(HIGHEST, Math.max(LOWEST, orbit.height + dy * DEGREES_PER_PIXEL)),
  }
}
export function zoomOrbit(orbit: Orbit, by: number): Orbit {
  return { ...orbit, zoom: Math.min(3.5, Math.max(0.6, orbit.zoom * by)) }
}

/** The camera of an orbit. The whole court fits at zoom 1, from the named views at least. */
export function orbitCamera(
  orbit: Orbit,
  width: number,
  height: number,
  fitted: number,
): CourtCamera {
  return {
    turn: orbit.turn,
    height: orbit.height,
    distance: fitted / orbit.zoom,
    screenX: width / 2,
    screenY: height * 0.54,
    light: 1,
  }
}
const CORNERS = [-HALF_LENGTH, HALF_LENGTH].flatMap(x =>
  [-HALF_WIDTH, HALF_WIDTH].flatMap(y => [0, NET_TOP + 1].map(z => ({ x, y, z }))),
)
/** How far away the camera has to be, so that the court just fills this much room. */
export function fitDistance(orbit: Orbit, width: number, height: number) {
  let distance = 40
  for (let round = 0; round < 6; round += 1) {
    const project = projector(orbitCamera({ ...orbit, zoom: 1 }, width, height, distance))
    const spots = CORNERS.flatMap(spot => project(spot) ?? [])
    const reach = Math.max(
      ...spots.map(spot => Math.abs(spot.x - width / 2) / (width * 0.46)),
      ...spots.map(spot => Math.abs(spot.y - height * 0.54) / (height * 0.42)),
    )
    distance = Math.max(12, distance * reach)
  }
  return distance
}

const LOOK_S = 1.3
const WALK_DEG = 26
const clampSide = (value: number) => Math.min(1, Math.max(-1, value))
const SAMPLES = 13
const PUSH_IN_S = 1.6
/** Holes in the track do not matter here: the camera only needs to know roughly where to look. */
function placeAt(points: readonly { at: number; x: number; y: number }[], at: number) {
  const next = points.findIndex(point => point.at > at)
  if (next === 0) return points[0]!
  if (next < 0) return points.at(-1)!
  const [from, to] = [points[next - 1]!, points[next]!]
  const share = (at - from.at) / Math.max(0.001, to.at - from.at)
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }
}
/**
 * The camera of the big screen goes with the ball: it leans towards the side that plays, a little
 * before the ball gets there, and closes in on the place where it comes down. It depends on nothing
 * but the time of the picture, so slow motion, a pause and a jump all look right.
 */
export function followCamera(
  route: BallRoute,
  at: number,
  base: CourtCamera,
  /** The camera also walks around the court to the side that plays. */
  walks = false,
): CourtCamera {
  const points = route.track ?? route.stops
  if (!points.length) return base
  let x = 0
  let y = 0
  for (let index = 0; index < SAMPLES; index += 1) {
    const place = placeAt(points, at + 0.25 + ((index / (SAMPLES - 1)) * 2 - 1) * LOOK_S)
    x += place.x / SAMPLES
    y += place.y / SAMPLES
  }
  const past = route.landing ? Math.min(1, Math.max(0, (at - route.landing.at) / PUSH_IN_S)) : 0
  const close = past * past * (3 - 2 * past)
  const lean = 0.1 + close * 0.45
  return {
    ...base,
    turn: base.turn + (walks ? WALK_DEG * Math.sin((clampSide(x / HALF_LENGTH) * Math.PI) / 2) : 0),
    height: base.height + close * 8,
    distance: base.distance * (1 - close * 0.24),
    look: { x: x * lean, y: y * lean },
  }
}
