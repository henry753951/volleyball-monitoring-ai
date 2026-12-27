import { motionFocus, motionPerson, type MotionMedia } from '../../utils/motionLayers'
import { mix, type Edit, type Contact } from './refine'

// Minimum-jerk timing: stationary position, velocity and acceleration at both ends.
function glide(t: number) {
  const k = Math.max(0, Math.min(1, t))
  return k * k * k * (10 + k * (6 * k - 15))
}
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
/** One continuous camera move. Frame the approach in advance, hold a fixed
 * scale at contact, then leave enough room for the whole flight. Looking at
 * a fixed destination avoids chasing noisy per-frame detections. */
export function rallyCrop(
  media: MotionMedia,
  index: number,
  edit: Edit,
  stage: boolean,
  landing?: Point,
) {
  const target = windowCentre(media, edit.hitFrame, () => edit.trackId, 4)
  if (!target) return { x: 0.5, y: 0.5, zoom: 1 }
  const before = glide(edit.progress * 2)
  const after = glide((edit.progress - 0.5) * 2)
  const travel = glide((edit.progress - 0.5) * 3.1)
  const start =
    windowCentre(media, Math.min(index, edit.hitFrame), () => edit.trackId, 11) ?? target
  const pan = stage ? 0.72 : 0.62
  const to =
    landing && landing.x >= 0 && landing.x <= 1 && landing.y >= 0 && landing.y <= 1
      ? landing
      : { x: 0.5, y: 0.5 }
  const lead = glide((edit.progress - 0.12) / 0.35)
  const centreX = mix(start.x, target.x, lead)
  const centreY = mix(start.y, target.y, lead)
  const x = mix(centreX, to.x, pan * travel)
  const y = mix(centreY, to.y, pan * travel)
  const magnification = stage
    ? Math.min(3.45, Math.max(1.35, 0.49 / target.size))
    : Math.min(1.78, Math.max(1.18, 0.35 / target.size))
  const envelope = before * (1 - after)
  const zoom = Math.exp(Math.log(magnification) * envelope * (1 - (stage ? 0.42 : 0.3) * travel))
  // A progressive push-in from midfield. With a small crop the edges would
  // otherwise hit the sensor boundary immediately and pan with a hard stop.
  const anchor = glide(Math.min(1, envelope * 1.45))
  return framed(mix(0.5, x, anchor), mix(0.5, y, anchor), zoom)
}
