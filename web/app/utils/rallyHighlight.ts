import { motionPerson, type MotionFrame } from './motionLayers'
import type { ReplayTouch } from './replayTouches'

export const HIGHLIGHT_RATE = 0.4
export const IMPACT_MS = 900
const HALF_WINDOW = 1.1
type Bounds = { start: number; end: number }

export function highlightWindow(seconds: number, duration: number, bounds?: Bounds) {
  return {
    start: Math.max(0, seconds - HALF_WINDOW, bounds?.start ?? 0),
    end: Math.min(duration, seconds + HALF_WINDOW, bounds?.end ?? duration),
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

function clipBounds(
  frames: readonly MotionFrame[],
  frame: number,
  id: number,
  fps: number,
  timeAt: (index: number) => number,
) {
  if (!playable(frames, frame, id)) return null
  const limit = Math.ceil(HALF_WINDOW * fps)
  let before = 0
  let after = 0
  while (before < limit && playable(frames, frame - before - 1, id)) before++
  while (after < limit && playable(frames, frame + after + 1, id)) after++
  // Keep at least 0.2 s either side and 1 s overall. Leave a frame of room for seek rounding.
  if (Math.min(before, after) < fps * 0.2 || before + after < fps) return null
  return {
    start: timeAt(frame - before + (before === limit ? 0 : 1)),
    end: timeAt(frame + after - (after === limit ? 0 : 1)),
  }
}

/** Prefer the last playable attack, then the last block or serve. Motion media defaults to 60 fps. */
export function pickRallyHighlight(
  touches: readonly ReplayTouch[],
  frames: readonly MotionFrame[],
  fps = 60,
  clipTimeUs?: readonly string[],
) {
  if (!frames.length || !Number.isFinite(fps) || fps <= 0) return null
  // The resolved contact frame may differ from the original event anchor by several frames.
  function timeAt(index: number) {
    const stamp = clipTimeUs?.[index]
    return stamp === undefined ? index / fps : Number(stamp) / 1_000_000
  }
  let best: (ReplayTouch & { trackId: number; bounds: Bounds }) | null = null
  for (const hit of touches) {
    const { trackId, group, frame } = hit
    const seconds = timeAt(frame)
    if (
      trackId == null ||
      hit.landing ||
      !Number.isFinite(seconds) ||
      seconds < 0 ||
      (group !== 'attack' && group !== 'block' && group !== 'serve')
    )
      continue
    if (best && (best.group === 'attack') !== (group === 'attack')) {
      if (best.group === 'attack') continue
    } else if (best && best.seconds >= seconds) continue
    const bounds = clipBounds(frames, frame, trackId, fps, timeAt)
    if (bounds && bounds.start < seconds && seconds < bounds.end)
      best = { ...hit, seconds, trackId, bounds }
  }
  return best
}
