import type { MotionMedia } from '~/utils/replay/motionLayers'
import { fitDistance } from '../court/ballCamera'
import { HALF_LENGTH, HALF_WIDTH, type CourtCamera } from '../court/courtCamera'
import { mix } from './refine'

export type Point = { x: number; y: number; z: number }

const flightCache = new WeakMap<MotionMedia['frames'], (number[] | null)[]>()
const separation = (a: number[], b: number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
const interpolate = (a: number[], b: number[], t: number) => a.map((n, k) => mix(n, b[k]!, t))
const MAX_STEP = 1.5
/** Metres in a second. With 25 pictures a second a hard ball goes far from one to the next. */
const FASTEST = MAX_STEP * 60

/** A second apparent depth can alternate with a consistent track. Do not
 * median-filter both branches into each other. Bridge only a short excursion
 * bounded by two implausible jumps and two mutually consistent endpoints.
 * Keep gaps, long runs and the recorded measurements untouched. */
export function flight(media: MotionMedia) {
  const { frames } = media
  const cached = flightCache.get(frames)
  if (cached?.length === frames.length) return cached
  const path = frames.map(({ ball }) => ball)
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1],
      b = path[i]
    if (!a || !b || separation(a, b) <= MAX_STEP) continue
    for (let n = 1; n <= 2; n++) {
      const end = path[i + n],
        last = path[i + n - 1]
      if (!end || !last) break
      if (separation(last, end) <= MAX_STEP || separation(a, end) > MAX_STEP * (n + 1)) continue
      const first = interpolate(a, end, 1 / (n + 1))
      if (separation(b, first) <= MAX_STEP) continue
      path[i] = first
      if (n === 2) path[i + 1] = interpolate(a, end, 2 / 3)
      break
    }
  }
  flightCache.set(frames, path)
  return path
}

/** View-only samples for the full-court renderer. Do not draw through a gap. */
export function broadcastBall(media: MotionMedia, frameTime: number, fps = 60) {
  const samples = flight(media)
  const frame = Math.floor(frameTime)
  const a = samples[frame],
    b = samples[frame + 1]
  if (!a) return null
  return b && frameTime > frame && separation(a, b) <= Math.max(MAX_STEP, FASTEST / fps)
    ? interpolate(a, b, frameTime - frame)
    : a
}

/** Only aim with plausible observations. Never change the player or ball data. */
export function aimAt(p?: number[] | null): Point | null {
  if (!p || !p.slice(0, 3).every(Number.isFinite) || p.length < 3) return null
  const x = p[0]! - HALF_LENGTH,
    y = HALF_WIDTH - p[1]!,
    z = p[2]!
  return Math.abs(x) < 17 && Math.abs(y) < 13 && z >= -0.5 && z < 14 ? { x, y, z } : null
}

/** The whole court from one place, for whoever turns the camera by hand. */
export function broadcastCamera(w: number, h: number, angle: number, zoom: boolean): CourtCamera {
  const base = { turn: angle, height: 23, screenX: w / 2, screenY: h * 0.56, light: 1 }
  return { ...base, distance: fitDistance({ ...base, zoom: 1 }, w, h) / (zoom ? 1.28 : 1) }
}
