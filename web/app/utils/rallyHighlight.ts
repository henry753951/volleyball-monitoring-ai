import { motionPerson, type MotionFrame } from './motionLayers'
import type { ReplayTouch } from './replayTouches'

export const IMPACT_MS = 1500
const LEAD_S = 1.35
const FOLLOW_S = 1.1
const AFTER_LANDING_S = 0.6
const AFTER_CONTACT_S = 0.5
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
const MIN_LEAD_S = 0.55
const FLOOR_M = 0.25
type Bounds = { start: number; end: number }

export function highlightWindow(seconds: number, duration: number, bounds?: Bounds) {
  return {
    start: Math.max(0, seconds - LEAD_S, bounds?.start ?? 0),
    end: Math.min(duration, bounds?.end ?? seconds + FOLLOW_S),
  }
}

function point3d(point: number[] | null) {
  return (
    !!point && Number.isFinite(point[0]) && Number.isFinite(point[1]) && Number.isFinite(point[2])
  )
}

/** The crop and the twin must be available together. Stop at the first gap in the same run. */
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

export interface HighlightFlight {
  trackId: number
  hitFrame: number
  block?: { frame: number; trackId: number | null; seconds: number }
  flightEndFrame?: number
  flightSeconds?: number
  landed?: boolean
}

export type RallyHighlight = ReplayTouch & HighlightFlight & { bounds: Bounds; freezeAt: number }

/** Use the same near-floor threshold as the court view. Never extrapolate through a missing arc. */
function measuredLanding(
  frames: readonly MotionFrame[],
  hit: number,
  timeAt: (i: number) => number,
) {
  let previous = hit
  let height = frames[hit]?.ball?.[2]
  for (let i = hit + 1; i < frames.length; i++) {
    const z = frames[i]?.ball?.[2]
    if (timeAt(i) - timeAt(previous) > 0.12) break
    if (z == null || !Number.isFinite(z)) continue
    if (height != null && height > FLOOR_M && z <= FLOOR_M && timeAt(i) - timeAt(hit) > 0.1)
      return i
    previous = i
    height = z
  }
  return undefined
}

/** A selected reel contact still needs the full list to find the next touch. */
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
  for (const [index, hit] of ordered.entries()) {
    const { trackId, group, frame } = hit
    if (
      trackId == null ||
      hit.landing ||
      !eligible(hit) ||
      (group !== 'attack' && group !== 'block' && group !== 'serve') ||
      !playable(frames, frame, trackId)
    )
      continue

    // The figure is needed through impact. From there the real video follows the ball.
    const seconds = timeAt(frame)
    let first = frame
    while (first > 0 && seconds - timeAt(first) < LEAD_S && playable(frames, first - 1, trackId))
      first--
    if (seconds - timeAt(first) < MIN_LEAD_S) continue
    const fullLead = seconds - timeAt(first) >= LEAD_S
    const start = fullLead ? seconds - LEAD_S : timeAt(first + 1)
    const adjacent = ordered[index + 1]
    const block =
      group === 'attack' &&
      adjacent?.group === 'block' &&
      !adjacent.landing &&
      isAttackBlock(hit, adjacent, timeAt(adjacent.frame) - seconds)
        ? { frame: adjacent.frame, trackId: adjacent.trackId, seconds: timeAt(adjacent.frame) }
        : undefined
    const release = block?.frame ?? frame
    const next = ordered.find(t => t.frame > release)
    const landing = !next || next.landing ? measuredLanding(frames, release, timeAt) : undefined
    const flightEndFrame = landing ?? (next?.landing ? undefined : next?.frame)
    const landed = landing !== undefined
    const end =
      flightEndFrame === undefined
        ? timeAt(release) + FOLLOW_S
        : timeAt(flightEndFrame) + (landed ? AFTER_LANDING_S : AFTER_CONTACT_S)
    if (!(start < seconds && seconds < end)) continue
    // Prefer a known outcome and an unbroken approach, then the later action.
    const rank =
      (group === 'attack' ? 4 : 0) +
      (block ? 2 : 0) +
      (landed ? 3 : next?.group === 'receive' ? 2 : flightEndFrame !== undefined ? 1 : 0) +
      (fullLead ? 0.5 : 0)
    if (rank < bestRank) continue
    bestRank = rank
    best = {
      ...hit,
      trackId,
      seconds,
      hitFrame: frame,
      ...(block ? { block } : {}),
      freezeAt: seconds + (timeAt(frame + 1) - seconds) * 0.25,
      bounds: { start, end },
      ...(flightEndFrame === undefined
        ? {}
        : { flightEndFrame, flightSeconds: timeAt(flightEndFrame), landed }),
    }
  }
  return best
}
