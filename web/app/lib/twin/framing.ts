import type { HighlightFlight } from '~/utils/replay/rallyHighlight'
import { motionFocus, motionPerson, type MotionMedia } from '~/utils/replay/motionLayers'
import { videoBall, type BallFrames } from './tracks'
import { glide } from './graphics'
import { mix, type Contact } from './refine'

type Point = { x: number; y: number }
type Center = Point & { size: number }
function centre(media: MotionMedia, i: number, id: number | null): Center | null {
  const p = motionPerson(media.frames, i, id)
  if (!p) return null
  const [l, t, r, b] = p.box
  const hips = [5, 6, 11, 12]
  const mean = (k: number) => hips.reduce((s, j) => s + p.uv[j]![k]! * 0.25, 0)
  const body = hips.every(j => p.uv[j]?.length === 2)
  return {
    x: (body ? mean(0) : (l! + r!) * 0.5) / media.width,
    y: (body ? mean(1) : (t! + b!) * 0.5) / media.height,
    size: Math.max(0.07, (b! - t!) / media.height),
  }
}

/** Sample the clip rather than accumulating filter state. Seeking from either
 * direction always produces the same image. A short gap cannot reset the crop. */
export function windowCentre(
  media: MotionMedia,
  index: number,
  track: (i: number) => number | null,
  radius: number,
) {
  let total = 0,
    x = 0,
    y = 0,
    size = 0
  const lo = Math.floor(index - radius)
  for (let i = lo; i <= index + radius; i++) {
    const t = Math.abs(i - index) / radius
    if (t >= 1) continue
    const sample = centre(media, i, track(i))
    if (!sample) continue
    const weight = (1 - t * t) ** 3
    total += weight
    x += weight * sample.x
    y += weight * sample.y
    size += weight * sample.size
  }
  if (total < 0.0001) return null
  return { x: x / total, y: y / total, size: size / total }
}

// Approach a sensor edge with a decreasing rate. A hard clamp produces a
// conspicuous stop even if the incoming camera path has zero jerk.
export function softFrame(center: number, half: number) {
  const room = 0.5 - half
  if (room <= 1e-6) return 0.5
  const t = (center - 0.5) / room
  if (Math.abs(t) <= 0.76) return center
  return 0.5 + Math.sign(t) * room * (0.76 + 0.24 * Math.tanh((Math.abs(t) - 0.76) / 0.24))
}
export function framed(x: number, y: number, zoom: number) {
  return { x: softFrame(x, 0.5 / zoom), y: softFrame(y, 0.5 / zoom), zoom }
}

export type Crop = Point & { zoom: number }
export const neutral: Crop = { x: 0.5, y: 0.5, zoom: 1 }
/** A clip may already be playing when analysis arrives. Start the first
 * push at its first drawable picture. A scrub must immediately restore the
 * requested composition instead of replaying that catch-up movement. */
const FOLLOW_ENTRY_SECONDS = 0.78
export function followEntry() {
  let origin: number | undefined
  return {
    reset() {
      origin = undefined
    },
    elapsed(time: number, from: number, paused: boolean) {
      if (origin === undefined) origin = paused ? from : Math.max(from, time)
      if (paused || time < origin || time - origin >= FOLLOW_ENTRY_SECONDS) origin = from
      return time - origin
    },
    seek(from: number) {
      origin = from
    },
  }
}

/** Establish the court before finding the subject. Finish an ordinary
 * follow shot on the same wide composition as the start of a reprise. */
export function frameFollow(crop: Crop, elapsed: number, remaining: number) {
  const amount = glide(Math.min(elapsed / FOLLOW_ENTRY_SECONDS, remaining / 0.72))
  if (amount === 1) return crop
  const zoom = Math.exp(amount * Math.log(crop.zoom))
  return { x: mix(0.5, crop.x, amount), y: mix(0.5, crop.y, amount), zoom }
}

const plans = new WeakMap<
  MotionMedia,
  { hits: readonly Contact[]; focus: number | null | undefined; close: boolean; crops: Crop[] }
>()

/** A finite impulse response filter in clip time. Include the whole frame
 * when observations run out: renormalising the last detection would keep it
 * at full zoom until the very first missing frame. */
export function followCrop(
  media: MotionMedia,
  index: number,
  hits: readonly Contact[],
  focus: number | null | undefined,
  close: boolean,
): Crop {
  let cached = plans.get(media)
  if (!cached || cached.hits !== hits || cached.focus !== focus || cached.close !== close) {
    const track = media.frames.map((_, i) => centre(media, i, motionFocus(hits, i, focus)))
    // Hold the same subject through brief dropouts, never bridge a side change.
    for (let i = 1; i < track.length; i++) {
      const last = track[i - 1]
      if (!last || track[i]) continue
      let j = i
      while (j < track.length && !track[j]) j++
      const next = track[j]
      if (next && j - i <= 8 && Math.hypot(next.x - last.x, next.y - last.y) < 0.12) {
        for (let k = i; k < j; k++) {
          const t = (k - i + 1) / (j - i + 1)
          track[k] = {
            x: mix(last.x, next.x, t),
            y: mix(last.y, next.y, t),
            size: mix(last.size, next.size, t),
          }
        }
      }
      i = j
    }
    cached = { hits, focus, close, crops: track.map((_, i) => targetAt(track, i, close)) }
    plans.set(media, cached)
  }
  // Smooth the final transform as well: when a subject is near the sensor
  // edge even a small change in zoom can otherwise swing the centre back.
  let sx = 0,
    sy = 0,
    z = 0,
    total = 0
  for (let i = Math.ceil(index - 21); i <= index + 21; i++) {
    const c = cached.crops[Math.max(0, Math.min(i, cached.crops.length - 1))]
    if (!c) continue
    const weight = (1 - ((i - index) / 21) ** 2) ** 3
    total += weight
    sx += weight * c.x
    sy += weight * c.y
    z += weight * c.zoom
  }
  return total ? { x: sx / total, y: sy / total, zoom: Math.max(1, z / total) } : neutral
}
function targetAt(track: (Center | null)[], index: number, close: boolean) {
  const at = index - 3,
    radius = 27
  let total = 0,
    n = 0,
    x = 0,
    y = 0,
    xx = 0,
    size = 0
  for (let i = Math.ceil(at - radius); i <= at + radius; i++) {
    const weight = (1 - ((i - at) / radius) ** 2) ** 3
    total += weight
    const p = track[Math.max(0, Math.min(track.length - 1, i))]
    if (!p) continue
    n += weight
    x += weight * p.x
    xx += weight * p.x * p.x
    y += weight * p.y
    size += weight * p.size
  }
  if (n < 0.0001) return neutral
  x /= n
  y /= n
  const spread = Math.sqrt(Math.max(0, xx / n - x * x))
  // During a transfer, leave both sides room instead of a fast pan through the net.
  const zoom = Math.min(close ? 2.5 : 2.02, Math.max(1.12, ((close ? 0.66 : 0.5) * n) / size))
  const amount = ((zoom - 1) * glide(n / total)) / (1 + (spread / 0.135) ** 2)
  return framed(
    0.5 + (x - 0.5) * Math.min(1, amount * 1.7),
    0.5 + (y - 0.545) * Math.min(1, amount * 1.7),
    1 + amount,
  )
}
/** A hit label alone cannot identify the blocker. Require two distinct,
 * continuous bodies on opposite sides. Do not chase a player who appeared
 * only after a cut or a track recovered on the far side of the court. */
export function blockPair(media: MotionMedia, edit: HighlightFlight, chunk?: BallFrames | null) {
  const { block, hitFrame, trackId, flightEndFrame } = edit
  if (
    !block ||
    block.trackId == null ||
    block.trackId === trackId ||
    block.frame < hitFrame ||
    (flightEndFrame != null && flightEndFrame <= block.frame)
  )
    return null
  const hitter = motionPerson(media.frames, hitFrame, trackId)
  const first = motionPerson(media.frames, hitFrame, block.trackId)
  const blocker = motionPerson(media.frames, block.frame, block.trackId)
  if (
    !hitter?.ground ||
    !first?.ground ||
    !blocker?.ground ||
    first.sourceId < 0 ||
    first.sourceId !== blocker.sourceId ||
    hitter.sourceId === first.sourceId ||
    (hitter.ground[0]! - 9) * (blocker.ground[0]! - 9) >= 0 ||
    Math.abs(blocker.ground[0]! - 9) > 2 ||
    Math.hypot(hitter.ground[0]! - blocker.ground[0]!, hitter.ground[1]! - blocker.ground[1]!) > 5.5
  )
    return null
  const actors = [hitter, first, blocker]
  if (
    actors.some(
      p =>
        !p.ground?.slice(0, 2).every(Number.isFinite) ||
        !p.xyz ||
        p.xyz.length !== 17 ||
        !p.xyz.every(v => v.length === 3 && v.every(Number.isFinite)) ||
        !p.box.every(Number.isFinite) ||
        p.box[2]! <= p.box[0]! ||
        p.box[3]! <= p.box[1]!,
    )
  )
    return null
  let x1 = Math.min(...actors.map(p => p.box[0]!)) / media.width
  let x2 = Math.max(...actors.map(p => p.box[2]!)) / media.width
  let y1 = Math.min(...actors.map(p => p.box[1]!)) / media.height
  let y2 = Math.max(...actors.map(p => p.box[3]!)) / media.height
  // Frame the entire incoming arc in advance. A single bad ball detection
  // must never change the zoom, even when the contact straddles two chunks.
  if (chunk) {
    let last = videoBall(chunk, hitFrame - 1)
    for (let i = hitFrame; i <= block.frame; i++) {
      const point = videoBall(chunk, i)
      if (point && last && Math.hypot(point.x - last.x, point.y - last.y) < 0.075) {
        x1 = Math.min(x1, last.x, point.x)
        x2 = Math.max(x2, last.x, point.x)
        y1 = Math.min(y1, last.y, point.y)
        y2 = Math.max(y2, last.y, point.y)
      }
      last = point
    }
  }
  if (!(x2 - x1 < 0.64 && y2 - y1 < 0.78)) return null
  return {
    blocker,
    id: block.trackId,
    frame: block.frame,
    x: (x1 + x2) * 0.5,
    y: (y1 + y2) * 0.5,
    dx:
      ((blocker.box[0]! + blocker.box[2]! - (hitter.box[0]! + hitter.box[2]!)) * 0.5) / media.width,
    // Allow for a wrist, the diameter of the ball, and a small transfer of emphasis.
    limit: Math.max(1, Math.min(0.68 / (x2 - x1), 0.79 / (y2 - y1))),
  }
}
