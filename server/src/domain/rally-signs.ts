/**
 * What one analysis shows about its rally: who served it, who seems to have won it, and whether it
 * was a rally at all. Pure reading of the engine's own JSON, without database access.
 */
import type { Side } from './rally-outcome.js'

const COURT_M = 18
const WIDTH_M = 9
const NET_M = COURT_M / 2
/** A serve is hit behind the end line or lands just inside it after the jump. */
const SERVE_BEHIND_M = 5
const SERVE_INSIDE_M = 4
/** Along the court. A ball tossed or rolled to the server is slower; nothing real is faster. */
const SERVE_SLOWEST_MPS = 6
const SERVE_FASTEST_MPS = 45
const SPEED_STEP_S = 0.1
/** The ball counts as seen without a break up to this many frames apart. */
const BREAK_FRAMES = 3
const ON_FLOOR_M = 0.4
/** The hand lets go of a low ball first; only later it can have landed. */
const LEAVES_HAND_S = 0.07
/** Closer to a line than this the place says nothing: one camera is not a line judge. */
const LINE_M = 0.5
/** A ball this close to the net fell from it and says nothing about the side. */
const UNDER_NET_M = 0.4
/** The serve is over this long after its touch; what follows is named after the reception. */
const SERVE_LASTS_S = 0.5
/** Seconds at the end of a clip in which a team celebrates a point. */
const CELEBRATION_S = 5
const CELEBRATION_LEAST_S = 0.1
const CELEBRATION_SHARE = 0.8

export interface RallySigns {
  /** The ball flew from this end over the net: the serve itself, seen in 3D. */
  flight: Side | null
  /** Seconds in which the model called the play a serve of each side; null when it cannot. */
  serving: { left: number; right: number } | null
  /** Which team was seen celebrating. */
  celebrating: Side | null
  /** Who gained when the ball went down: it fell in the other half, or the others touched it last. */
  landing: Side | null
}

type Ball = readonly [frame: number, along: number, across: number, height: number]
interface Activity {
  frame: number
  side: Side
  play: string
  confidence: number
}
interface Touch {
  frame: number
  side: Side | null
  action: string | null
}

const other = (side: Side): Side => (side === 'LEFT' ? 'RIGHT' : 'LEFT')
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** Both spellings the engines use: `l_winpoint` and `left winpoint`. */
export function readActivities(frames: unknown): Activity[] {
  return list(frames).flatMap(value => {
    const { label, confidence, frame_index: frame } = record(value)
    const match = typeof label === 'string' ? /^(l|left|r|right)[ _](\w+)$/.exec(label) : null
    if (!match || typeof confidence !== 'number' || !Number.isFinite(Number(frame))) return []
    const side: Side = match[1]!.startsWith('l') ? 'LEFT' : 'RIGHT'
    return [{ frame: Number(frame), side, play: match[2]!, confidence }]
  })
}

/** The first flight that begins at one end of the court and passes the net at the speed of a serve. */
export function serveFlight(ball: readonly Ball[], fps: number): Side | null {
  const step = Math.max(2, Math.round(fps * SPEED_STEP_S))
  const along = new Map(ball.map(([frame, x]) => [frame, x]))
  const speed = (frame: number, direction: number) => {
    for (let back = step; back < step * 2; back += 1) {
      const before = along.get(frame - back)
      if (before !== undefined) return (direction * (along.get(frame)! - before) * fps) / back
    }
    return null
  }
  const joined = (index: number) => ball[index]![0] - ball[index - 1]![0] <= BREAK_FRAMES
  for (let index = 1; index < ball.length; index += 1) {
    const [frame, now] = ball[index]!
    const before = ball[index - 1]![1]
    if (now === before || (before - NET_M) * (now - NET_M) > 0 || !joined(index)) continue
    const direction = now > before ? 1 : -1
    const passing = speed(frame, direction)
    if (passing === null || passing < SERVE_SLOWEST_MPS || passing > SERVE_FASTEST_MPS) continue
    let start = index
    while (
      start > 0 &&
      joined(start) &&
      (speed(ball[start]![0], direction) ?? Infinity) > SERVE_SLOWEST_MPS
    )
      start -= 1
    const from = direction > 0 ? ball[start]![1] : COURT_M - ball[start]![1]
    if (from > -SERVE_BEHIND_M && from < SERVE_INSIDE_M) return direction > 0 ? 'LEFT' : 'RIGHT'
  }
  return null
}

/** Who gained from the end of the ball after the last touch. */
export function landingWinner(
  ball: readonly Ball[],
  last: Touch | undefined,
  fps: number,
): Side | null {
  if (!last) return null
  const floor = ball.findIndex(
    ([frame, , , height], index) =>
      frame > last.frame + fps * LEAVES_HAND_S &&
      height <= ON_FLOOR_M &&
      index > 0 &&
      index < ball.length - 1 &&
      height <= ball[index - 1]![3] &&
      height <= ball[index + 1]![3],
  )
  const [, x, y] = ball[floor] ?? [0, Number.NaN, Number.NaN]
  const inside = x > LINE_M && x < COURT_M - LINE_M && y > LINE_M && y < WIDTH_M - LINE_M
  if (floor >= 0 && inside)
    return Math.abs(x - NET_M) < UNDER_NET_M ? null : x < NET_M ? 'RIGHT' : 'LEFT'
  // Nobody of theirs could keep it up. An attack that was not seen to land may be either.
  return last.side && last.action === 'digging' ? other(last.side) : null
}

/** One side only when it is clearly one-sided. */
export function celebratingSide(
  activities: readonly Activity[],
  fromFrame: number,
  fps: number,
): Side | null {
  let left = 0
  let right = 0
  for (const { frame, play, side, confidence } of activities) {
    if (play !== 'winpoint' || frame <= fromFrame) continue
    if (side === 'LEFT') left += confidence
    else right += confidence
  }
  const total = left + right
  if (total < fps * CELEBRATION_LEAST_S) return null
  if (left / total >= CELEBRATION_SHARE) return 'LEFT'
  return right / total >= CELEBRATION_SHARE ? 'RIGHT' : null
}

function readTouches(domain: Record<string, unknown>): Touch[] {
  const sides = new Map(
    list(domain.tracks).map(value => {
      const { track_id: id, court_side: side } = record(value)
      return [id, side === 'left' ? 'LEFT' : side === 'right' ? 'RIGHT' : null] as const
    }),
  )
  return list(domain.contact_events).flatMap(value => {
    const event = record(value)
    const frame = Number(event.anchor_frame_index)
    if (!Number.isFinite(frame)) return []
    const actor = record(list(event.actors)[0])
    const { label } = record(actor.action)
    const { x } = record(actor.court_pos)
    const standing = typeof x !== 'number' || Math.abs(x - 0.5) < 0.03 ? null : x < 0.5
    const side =
      sides.get(actor.track_id) ?? (standing === null ? null : standing ? 'LEFT' : 'RIGHT')
    return [{ frame, side, action: typeof label === 'string' ? label : null }]
  })
}

/** Null when the analysis says nothing about its own length. */
export function readRallySigns(value: unknown, durationS: number): RallySigns | null {
  const domain = record(value)
  const extensions = record(domain.extensions)
  const frames = Number(extensions.canonical_frame_count)
  if (!(frames > 0) || !(durationS > 0)) return null
  const fps = frames / durationS
  const activities = readActivities(record(extensions.group_activity).frames)
  const touches = readTouches(domain)
  const trajectory = record(extensions.ball_trajectory_3d)
  // Where nobody saw the ball its way was worked out. That is for drawing and proves nothing.
  const calculated = list(trajectory.calculated).flatMap(value => {
    const [from, to] = list(value).map(Number)
    return from !== undefined && to !== undefined ? [[from, to] as const] : []
  })
  const ball = list(trajectory.frames).filter(
    (row): row is Ball =>
      Array.isArray(row) &&
      row.length === 4 &&
      row.every(Number.isFinite) &&
      !calculated.some(([from, to]) => row[0] >= from && row[0] <= to),
  )
  const [first] = touches
  const last = touches.at(-1)
  const served = first ? first.frame + fps * SERVE_LASTS_S : frames
  const serving = { left: 0, right: 0 }
  for (const { frame, play, side, confidence } of activities)
    if (play === 'serve' && frame <= served)
      serving[side === 'LEFT' ? 'left' : 'right'] += confidence / fps
  return {
    flight: serveFlight(ball, fps),
    serving: namesServes(extensions) ? serving : null,
    celebrating: celebratingSide(
      activities,
      Math.max(last?.frame ?? 0, frames - CELEBRATION_S * fps),
      fps,
    ),
    landing: landingWinner(ball, last, fps),
  }
}

/** The older model has no name for a serve; then its silence means nothing. */
function namesServes(extensions: Record<string, unknown>) {
  const activity = record(extensions.group_activity)
  return list(activity.frames).some(value => /^(left|right) /.test(String(record(value).label)))
}

/** Seconds of "somebody serves" that make a piece with touches a rally. */
const SERVING_S = 0.4
/**
 * Nobody keeps the ball in the air this long except in play. The piece may simply have been cut
 * after its serve; a replay in slow motion is shorter.
 */
const MANY_TOUCHES = 4

/**
 * Whether a piece of the recording is a rally. Replays show touches but no serve; players walking
 * back show neither. A missed serve often has no touch besides the serve, but its flight.
 */
export function wasPlayed(
  signs: RallySigns | null,
  touches: number,
  opensWithServe: boolean,
): boolean {
  if (!signs?.serving) return touches > 0
  const named = Math.max(signs.serving.left, signs.serving.right) >= SERVING_S
  if (touches >= MANY_TOUCHES) return true
  if (signs.flight && (named || touches > 0)) return true
  return touches > 0 && (opensWithServe || (named && touches > 1))
}
