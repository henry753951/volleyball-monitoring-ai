/**
 * The one way of the ball through a rally. The engine takes the ball of its 3D model, corrects it
 * with the pictures and works out what nobody saw. Every page, the statistics and the judging of
 * points read it here, so that a ball never flies in two different ways.
 */

/** Seconds of the clip, metres along, across and above the court; a 1 where nobody saw the ball. */
export type BallPathPoint = [number, number, number, number, 1?]
export interface BallPathLanding {
  at: number
  along: number
  across: number
  /** The ball was seen there. A place that was only worked out must not decide a point. */
  seen: boolean
}
export interface BallPath {
  points: BallPathPoint[]
  /**
   * The engine has filled the holes and followed the ball to the floor. Without it the analysis is
   * an old one, and a page may join the ends itself.
   */
  whole: boolean
  /** Where it came down after the last touch. */
  landing: BallPathLanding | null
}

const AXES = '["frame_index","along_court_m","across_court_m","height_m"]'
const WHOLE = /^flights_v([2-9]|\d{2,})$/
/** Enough for drawing; a rally of a minute then has two thousand places. */
const STEP_S = 1 / 32
const COURT_M = 18
const WIDTH_M = 9

const record = (value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const list = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : [])
const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

/** The stretches of frames that were worked out. */
function calculatedFrames(trajectory: Record<string, unknown>) {
  const ranges = list(trajectory.calculated).flatMap(value => {
    const [from, to] = list(value).map(Number)
    return from !== undefined && to !== undefined && Number.isFinite(from + to)
      ? [[from, to] as const]
      : []
  })
  return (frame: number) => ranges.some(([from, to]) => frame >= from && frame <= to)
}

function readLanding(
  domain: Record<string, unknown>,
  fps: number,
  calculated: (frame: number) => boolean,
): BallPathLanding | null {
  let last: Record<string, unknown> | null = null
  for (const value of list(domain.contact_events)) {
    const event = record(value)
    if (!last || Number(event.anchor_frame_index) >= Number(last.anchor_frame_index)) last = event
  }
  if (!last) return null
  const lands = record(record(record(record(last.extensions).detection).ball_3d).lands)
  const place = record(lands.court_pos)
  const [after, x, y] = [number(lands.after_s), number(place.x), number(place.y)]
  const from = Number(last.anchor_frame_index)
  if (after === null || x === null || y === null || !Number.isFinite(from)) return null
  const at = from / fps + after
  return {
    at,
    along: x * COURT_M,
    across: y * WIDTH_M,
    // The engine says itself whether the ball was seen to jump up from there; older ones do not.
    seen:
      typeof lands.seen === 'boolean'
        ? lands.seen
        : lands.calculated !== true && !calculated(Math.round(at * fps)),
  }
}

/** From the engine's own JSON. Null when it has no ball in 3D. `step` 0 keeps every picture. */
export function readBallPath(value: unknown, fps: number, step = STEP_S): BallPath | null {
  const domain = record(value)
  const trajectory = record(record(domain.extensions).ball_trajectory_3d)
  if (!Array.isArray(trajectory.frames) || JSON.stringify(trajectory.axes) !== AXES || !(fps > 0))
    return null
  const calculated = calculatedFrames(trajectory)
  const landing = readLanding(domain, fps, calculated)
  const down = landing && Math.round(landing.at * fps)
  const points: BallPathPoint[] = []
  let last = -1
  for (const row of trajectory.frames as unknown[]) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(Number.isFinite)) continue
    const [frame, along, across, height] = row as [number, number, number, number]
    const at = frame / fps
    // The place on the floor always stays, so the drawn way ends where the ball came down.
    if (at - last < step - 0.001 && frame !== down) continue
    last = at
    const time = Math.round(at * 1_000) / 1_000
    points.push(
      calculated(frame) ? [time, along, across, height, 1] : [time, along, across, height],
    )
  }
  if (points.length < 2) return null
  return { points, whole: WHOLE.test(String(trajectory.correction)), landing }
}

/** Nearer to a line than this it could be either: one camera is not a line judge. */
const LINE_M = 0.6
/** Whether a landing was in, out or too close to call. */
export function judgePlace(along: number, across: number): 'in' | 'out' | null {
  const inside = Math.min(along, COURT_M - along, across, WIDTH_M - across)
  return inside > LINE_M ? 'in' : inside < -LINE_M ? 'out' : null
}
