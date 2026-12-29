import type { HighlightFlight } from '~/utils/replay/rallyHighlight'
import { motionFocus, motionPerson, type MotionMedia } from '~/utils/replay/motionLayers'
import { videoBall, type BallFrames } from './tracks'
import { glide, shot } from './graphics'
import { mix, type Edit, type Contact } from './refine'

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
function windowCentre(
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
function framed(x: number, y: number, zoom: number) {
  return { x: softFrame(x, 0.5 / zoom), y: softFrame(y, 0.5 / zoom), zoom }
}

type Crop = Point & { zoom: number }
const neutral: Crop = { x: 0.5, y: 0.5, zoom: 1 }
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
/** A ball can arc well above the line to its destination. Follow only
 * sustained excursions, using the same bounded neighbourhood in either
 * playback direction. A single bad detection cannot move the camera. */
function flightGuide(chunk: BallFrames, at: number, edit: Edit) {
  const until = edit.flightEndFrame ?? Infinity
  const t = Math.min(at, until)
  // Hold the last credible aim during a dropout. If the track reappears
  // across the court with no plausible path, widen once instead of whipping
  // the audience across the net. Only the virtual camera is affected.
  const radius = 6
  const samples: (Point & { frame: number })[] = []
  // A missing endpoint may be bracketed by the first observations after it.
  // The camera itself still stops travelling at the selected contact.
  const last = Number.isFinite(until) && !videoBall(chunk, until) ? until + 5 : until
  for (let frame = edit.hitFrame; frame <= Math.min(last, Math.ceil(t) + 18); frame++) {
    const p = videoBall(chunk, frame)
    if (p) samples.push({ ...p, frame })
  }
  const points = samples.filter((p, i) => {
    const close = (q: typeof p | undefined) =>
      q && Math.abs(q.frame - p.frame) <= 3 && Math.hypot(q.x - p.x, q.y - p.y) < 0.14
    return close(samples[i - 1]) || close(samples[i + 1])
  })
  if (!points.length) return null
  let release = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!
    if (Math.hypot(b.x - a.x, b.y - a.y) > 0.1 + 0.058 * (b.frame - a.frame)) {
      points.length = i
      release = glide((t - a.frame + 5) / 14)
      break
    }
  }
  let x = 0,
    y = 0,
    sum = 0,
    slot = 0
  for (let f = Math.ceil(t - radius); f <= t + radius; f++) {
    while (slot < points.length && points[slot]!.frame < f) slot++
    const a = points[slot - 1] ?? points[slot]!,
      b = points[slot] ?? a
    const weight = (1 - ((f - t) / radius) ** 2) ** 3
    const ratio = a === b ? 0 : (f - a.frame) / (b.frame - a.frame)
    x += mix(a.x, b.x, ratio) * weight
    y += mix(a.y, b.y, ratio) * weight
    sum += weight
  }
  return sum > 0
    ? { x: x / sum, y: y / sum, release, weight: glide((t - points[0]!.frame + 5) / 6) }
    : null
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

const UNTRACKED_SIZE = 0.24
/** The camera trails the ball a little, like one in a hand. */
const LAG_FRAMES = 4
/** One continuous camera move. Frame the approach in advance, hold a fixed
 * scale at contact, then leave enough room for the whole flight. Looking at
 * a fixed destination avoids chasing noisy per-frame detections. */
export function rallyCrop(
  media: MotionMedia,
  index: number,
  edit: Edit,
  stage: boolean,
  landing?: Point,
  chunk?: BallFrames | null,
) {
  const target =
    windowCentre(media, edit.hitFrame, () => edit.trackId, 4) ??
    (edit.ball ? { ...edit.ball, size: UNTRACKED_SIZE } : null)
  if (!target) return neutral
  const pair = blockPair(media, edit, chunk)
  // Without a certain pair the footage still keeps both sides of the net.
  const block = pair ? null : edit.block
  const other = block && windowCentre(media, block.frame, () => block.trackId, 4)
  const apart = other ? Math.abs(other.x - target.x) : 0
  if (other && apart < 0.5) {
    target.x = (target.x + other.x) / 2
    target.y = (target.y + other.y) / 2
    target.size += apart
  }
  const move = shot(edit)
  const start =
    windowCentre(media, Math.min(index, edit.hitFrame), () => edit.trackId, 11) ?? target
  const to =
    landing && landing.x >= 0 && landing.x <= 1 && landing.y >= 0 && landing.y <= 1
      ? landing
      : { x: 0.5, y: 0.5 }
  const pairX = pair ? pair.x + pair.dx * (move.transfer - 0.5) * 0.16 : target.x
  const centreX = mix(start.x, pairX, move.lead)
  const centreY = mix(start.y, pair?.y ?? target.y, move.lead)
  // One continuous composition. Track the flight, then pull back from the
  // landing spot, with identical framing in the real and virtual passes.
  const travel = glide(move.flight)
  let x = mix(centreX, to.x, travel * 0.91)
  let y = mix(centreY, to.y, travel * 0.81)
  const magnification = Math.min(
    pair?.limit ?? Infinity,
    stage
      ? Math.min(3.1, Math.max(1.35, 0.48 / target.size))
      : Math.min(1.78, Math.max(1.18, 0.35 / target.size)),
  )
  const guide = chunk && move.flight > 0 ? flightGuide(chunk, index - LAG_FRAMES, edit) : null
  const envelope = move.approach * (1 - move.pullout) * (1 - (guide?.release ?? 0))
  // Ease out just enough to fit the flight without starting a second zoom.
  const zoom = Math.exp(Math.log(magnification) * envelope * (1 - 0.18 * travel))
  if (guide && envelope > 0) {
    const influence = guide.weight * glide(move.flight / 0.25)
    // A soft dead zone keeps ordinary motion inside the composition.
    const adjust = (distance: number) => {
      const slack = 0.21 / zoom
      return distance - slack * Math.tanh(distance / slack)
    }
    x += adjust(guide.x - x) * influence
    y += adjust(guide.y - y) * influence
  }
  // Keep the destination pinned while widening. softFrame centres the shot
  // as the available sensor margin closes, without a second reverse pan.
  const anchor = glide(Math.min(1, move.approach * 1.28))
  return framed(mix(0.5, x, anchor), mix(0.5, y, anchor), zoom)
}
