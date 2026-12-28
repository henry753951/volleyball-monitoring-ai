import { planHighlight, type HighlightScript } from './highlightScript'
import { motionPerson, type MotionFrame } from './motionLayers'
import type { ReplayTouch } from './replayTouches'

// A deflection at the net belongs to the same shot, unlike a later defensive touch.
export const BLOCK_WINDOW_S = 0.45
export function isAttackBlock(
  attack: { trackId: number | null; side: string | null },
  block: { trackId: number | null; side: string | null },
  gap: number,
) {
  return (
    gap >= 0 &&
    gap <= BLOCK_WINDOW_S &&
    (attack.trackId == null || block.trackId == null || attack.trackId !== block.trackId) &&
    (!attack.side || !block.side || attack.side !== block.side)
  )
}
/** A figure may be missing this long; the picture goes on through it. */
export const TRACK_GAP_S = 0.1
const FLOOR_M = 0.25
/** Without a sight of the floor the ball is dead this long after the last touch. */
const DEAD_AFTER_S = 1.4
/** A film that runs on after the point does not belong to it. */
const LONGEST_FLIGHT_S = 4.5

function point3d(point: number[] | null) {
  return (
    !!point && Number.isFinite(point[0]) && Number.isFinite(point[1]) && Number.isFinite(point[2])
  )
}

/** The crop and the twin must be available together. */
function playable(frames: readonly MotionFrame[], index: number, id: number) {
  const person = motionPerson(frames, index, id)
  if (!person?.xyz || person.xyz.length < 17 || !point3d(person.ground) || !person.box) return false
  const [left, top, right, bottom] = person.box
  return (
    left != null &&
    top != null &&
    right != null &&
    bottom != null &&
    right > left &&
    bottom > top &&
    person.box.every(Number.isFinite) &&
    person.xyz.slice(0, 17).every(point3d)
  )
}
const WRISTS = [9, 10] as const
/** A hand and the ball are never exactly together in the figures; this much is a different player. */
const REACH_M = 1.3
const REACH_FRAMES = 4
/** False only when figure and ball are both known around the hit and never come near each other. */
export function reachesBall(frames: readonly MotionFrame[], hit: number, id: number | null) {
  let nearest = Infinity
  for (let index = hit - REACH_FRAMES; index <= hit + REACH_FRAMES; index++) {
    const ball = frames[index]?.ball
    const joints = motionPerson(frames, index, id)?.xyz
    if (!ball || !point3d(ball) || !joints) continue
    for (const wrist of WRISTS) {
      const hand = joints[wrist]
      if (hand && point3d(hand))
        nearest = Math.min(
          nearest,
          Math.hypot(hand[0]! - ball[0]!, hand[1]! - ball[1]!, hand[2]! - ball[2]!),
        )
    }
  }
  return nearest === Infinity || nearest <= REACH_M
}
/** The figure is there from the first to the last frame, but for short gaps. */
export function figureLasts(
  frames: readonly MotionFrame[],
  from: number,
  to: number,
  id: number | null,
  gap: number,
) {
  if (id === null) return false
  let missing = 0
  for (let i = from; i <= to; i++) {
    missing = playable(frames, i, id) ? 0 : missing + 1
    if (missing > gap) return false
  }
  return true
}

export interface HighlightFlight {
  trackId: number | null
  hitFrame: number
  /** Where the ball is in the picture at the hit, for a player who was not tracked. */
  ball?: { x: number; y: number } | null
  block?: { frame: number; trackId: number | null; seconds: number }
  flightEndFrame?: number
  landed?: boolean
}
export interface RallyHighlight extends HighlightFlight {
  seconds: number
  script: HighlightScript
  /** Inside the frame of the deciding contact. */
  freezeAt: number
  /** The figures are known well enough to be built. */
  twin: boolean
}

/** The first sight of the ball on the floor. `seen` is false when its way down was missed. */
function floorAfter(
  frames: readonly MotionFrame[],
  touch: number,
  timeAt: (index: number) => number,
) {
  let previous = touch
  let height = frames[touch]?.ball?.[2]
  for (let i = touch + 1; i < frames.length; i++) {
    const z = frames[i]?.ball?.[2]
    if (z == null || !Number.isFinite(z)) continue
    if (z <= FLOOR_M && (height == null || height > FLOOR_M) && timeAt(i) - timeAt(touch) > 0.1)
      return { frame: i, seen: timeAt(i) - timeAt(previous) <= 0.12 }
    previous = i
    height = z
  }
  return null
}

const SCORING = new Set(['attack', 'block', 'serve'])

/** The hit that won, with the block that belongs to it, until the ball is dead. */
export function pickRallyHighlight(
  touches: readonly ReplayTouch[],
  frames: readonly MotionFrame[],
  fps = 60,
  clipTimeUs?: readonly string[],
  eligible: (touch: ReplayTouch) => boolean = () => true,
) {
  if (!frames.length || !Number.isFinite(fps) || fps <= 0) return null
  function timeAt(index: number) {
    const stamp = clipTimeUs?.[index]
    return stamp === undefined ? index / fps : Number(stamp) / 1_000_000
  }
  const ordered = touches
    .filter(t => Number.isInteger(t.frame) && t.frame >= 0 && t.frame < frames.length)
    .sort((a, b) => a.frame - b.frame)
  let best: RallyHighlight | null = null
  let bestRank = -1
  for (const [index, winner] of ordered.entries()) {
    if (winner.landing || !SCORING.has(winner.group) || !eligible(winner)) continue
    const pairs = (attack?: ReplayTouch, block?: ReplayTouch) =>
      attack?.group === 'attack' &&
      block?.group === 'block' &&
      !block.landing &&
      isAttackBlock(attack, block, timeAt(block.frame) - timeAt(attack.frame))
    const blockWins = pairs(ordered[index - 1], winner)
    const hit = blockWins ? ordered[index - 1]! : winner
    const block = blockWins
      ? winner
      : pairs(winner, ordered[index + 1])
        ? ordered[index + 1]
        : undefined
    const at = ordered.indexOf(hit)
    const release = block?.frame ?? hit.frame
    // Whatever is touched after the winning hit could not save the ball.
    const lastTouch = ordered.findLast(t => !t.landing && t.frame >= release)!
    const landing = ordered.find(t => t.landing && t.frame > release)
    const floor = floorAfter(frames, lastTouch.frame, timeAt)
    const seconds = timeAt(hit.frame)
    const film = timeAt(frames.length - 1)
    const dead = floor
      ? timeAt(floor.frame)
      : landing
        ? timeAt(landing.frame)
        : timeAt(lastTouch.frame) + DEAD_AFTER_S
    const setter = ordered[at - 1]
    const script = planHighlight({
      hit: seconds,
      block: block && timeAt(block.frame),
      blockWins,
      set: setter?.group === 'set' ? timeAt(setter.frame) : undefined,
      dead: Math.min(dead, timeAt(release) + LONGEST_FLIGHT_S),
      film,
    })
    if (!(script.start < seconds && script.last < script.end)) continue
    const frameNear = (time: number) =>
      Math.max(0, Math.min(frames.length - 1, hit.frame + Math.round((time - seconds) * fps)))
    const gap = Math.ceil(TRACK_GAP_S * fps)
    const own = reachesBall(frames, hit.frame, hit.trackId)
    const twin =
      own &&
      playable(frames, hit.frame, hit.trackId ?? -1) &&
      figureLasts(frames, frameNear(script.twin), frameNear(script.back), hit.trackId, gap)
    const rank = (hit.group === 'attack' ? 4 : 0) + (twin ? 2 : 0) + (block ? 1 : 0)
    if (rank < bestRank) continue
    bestRank = rank
    const held = blockWins ? release : hit.frame
    const flightEndFrame = floor?.frame ?? landing?.frame
    best = {
      // Without a figure the picture stays with the ball, instead of with somebody who stands by.
      trackId: own ? hit.trackId : null,
      hitFrame: hit.frame,
      ball: hit.ball,
      seconds,
      script,
      twin,
      freezeAt: timeAt(held) + (timeAt(held + 1) - timeAt(held)) * 0.25,
      ...(block
        ? { block: { frame: block.frame, trackId: block.trackId, seconds: timeAt(block.frame) } }
        : {}),
      ...(flightEndFrame === undefined ? {} : { flightEndFrame }),
      landed: !!floor?.seen,
    }
  }
  return best
}
