import type { MotionMedia } from '../../utils/motionLayers'
import { fitDistance } from '../ballCamera'
import { HALF_LENGTH, HALF_WIDTH, type CourtCamera } from '../courtCamera'
import { ease, mix, type Contact } from './refine'

type Point = { x: number; y: number; z: number }
type Cue = Point & { frame: number }
type Path = { key: string; points: Point[]; reserve: number[] }
const plans = new WeakMap<MotionMedia['frames'], Path>()

const flightCache = new WeakMap<MotionMedia['frames'], (number[] | null)[]>()
const separation = (a: number[], b: number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
const interpolate = (a: number[], b: number[], t: number) => a.map((n, k) => mix(n, b[k]!, t))
const MAX_STEP = 1.5

/** A second apparent depth can alternate with a consistent track. Do not
 * median-filter both branches into each other. Bridge only a short excursion
 * bounded by two implausible jumps and two mutually consistent endpoints.
 * Keep gaps, long runs and the recorded measurements untouched. */
function flight(media: MotionMedia) {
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
export function broadcastBall(media: MotionMedia, frameTime: number) {
  const samples = flight(media)
  const frame = Math.floor(frameTime)
  const a = samples[frame],
    b = samples[frame + 1]
  if (!a) return null
  return b && frameTime > frame && separation(a, b) <= MAX_STEP
    ? interpolate(a, b, frameTime - frame)
    : a
}

/** Only aim with plausible observations. Never change the player or ball data. */
function point(p?: number[] | null): Point | null {
  if (!p || !p.slice(0, 3).every(Number.isFinite) || p.length < 3) return null
  const x = p[0]! - HALF_LENGTH,
    y = HALF_WIDTH - p[1]!,
    z = p[2]!
  return Math.abs(x) < 17 && Math.abs(y) < 13 && z >= -0.5 && z < 14 ? { x, y, z } : null
}

function between(a: Point, b: Point, t: number): Point {
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t) }
}

function centre(points: Point[]) {
  const middle = (k: keyof Point) =>
    points.map(p => p[k]).sort((a, b) => a - b)[Math.floor(points.length / 2)]!
  return { x: middle('x'), y: middle('y'), z: middle('z') }
}

/** Lock the destination once at each contact. A changing ID between contacts
 * must not pull the camera back to the previous player or over to a substitute. */
function plan(media: MotionMedia, hits: readonly Contact[]) {
  const { frames } = media
  const key = frames.length + ':' + hits.map(h => h.frame + '_' + h.trackId).join(',')
  const cached = plans.get(frames)
  if (cached?.key === key) return cached
  const balls = flight(media).map(point)
  const cues: Cue[] = []
  for (const hit of hits) {
    const { frame, trackId } = hit
    if (!frames[frame]) continue
    const players: Point[] = []
    if (trackId != null)
      for (let i = frame - 3; i <= frame + 3; i++) {
        const ground = point(frames[i]?.people.find(p => p.id === trackId)?.ground)
        if (ground) players.push(ground)
      }
    const actor = players.length ? centre(players) : null
    const ball = balls[frame]
    const at =
      actor && ball && Math.hypot(actor.x - ball.x, actor.y - ball.y) < 2.5
        ? between(ball, actor, 0.38)
        : (ball ?? actor)
    if (at) cues.push({ ...at, frame })
  }
  cues.sort((a, b) => a.frame - b.frame)
  const points: Point[] = []
  let next = 0
  for (let i = 0; i < frames.length; i++) {
    while (next < cues.length && cues[next]!.frame <= i) next++
    const from = cues[next - 1],
      to = cues[next]
    const target =
      from && to ? between(from, to, ease((i - from.frame) / (to.frame - from.frame))) : null
    const ball = balls[i]
    // Leave room for the receiver before the ball arrives. The measured
    // trajectory still controls long arcs and the run out after the last hit.
    const p =
      ball && target
        ? {
            ...between(
              ball,
              target,
              0.43 * (1 - ease((Math.hypot(ball.x - target.x, ball.y - target.y) - 2.5) / 5)),
            ),
            z: ball.z,
          }
        : (ball ?? target ?? (from?.frame === i ? from : null))
    if (!p) continue
    const last = points.at(-1) ?? p
    const start = points.length - 1
    for (let j = start + 1; j < i; j++) points.push(between(last, p, (j - start) / (i - start)))
    points.push(p)
  }
  if (points.length) while (points.length < frames.length) points.push(points.at(-1)!)
  // Look either side of a lob. In a long exchange a single high pass
  // should not leave the camera pulled back for the rest of the rally.
  const reserve = balls.map((_, i) => {
    let peak = 0
    for (let j = Math.max(0, i - 19); j <= Math.min(i + 19, balls.length - 1); j++)
      peak = Math.max(peak, balls[j]?.z ?? 0)
    return peak
  })
  const shot = { key, points, reserve }
  plans.set(frames, shot)
  return shot
}

/** A continuous, centred shutter with a small lead. At the edges, hold the
 * first/last observation rather than letting a smaller window change the pan.
 * Its weights and both derivatives vanish when samples enter or leave. */
function gaze(points: Point[], frameTime: number) {
  const at = frameTime + 3.4
  const radius = 23
  let x = 0,
    y = 0,
    z = 0,
    total = 0
  for (let frame = Math.ceil(at - radius); frame <= at + radius; frame++) {
    const weight = (1 - ((frame - at) / radius) ** 2) ** 3
    const p = points[Math.min(points.length - 1, Math.max(0, frame))]!
    x += weight * p.x
    y += weight * p.y
    // The upper arc needs headroom even when the last few samples of a
    // lob drop out. A power mean anticipates it without snapping to a maximum.
    z += weight * p.z ** 6
    total += weight
  }
  return { x: x / total, y: y / total, z: (z / total) ** (1 / 6) }
}

/** Ease out before an apex, then return at the same rate. Keep the normal
 * distance exactly fixed whenever the arc fits the existing composition. */
function clearance(reserve: number[], at: number, base: number, zoom: boolean) {
  let total = 0,
    reach = 0
  const radius = 27
  for (let i = Math.ceil(at - radius); i <= at + radius; i++) {
    const weight = (1 - ((i - at) / radius) ** 2) ** 3
    const height = reserve[Math.max(0, Math.min(i, reserve.length - 1))]!
    reach += weight * Math.max(0, (zoom ? 2.75 : 3.5) + 1.32 * height - base)
    total += weight
  }
  return base + reach / total
}

/** One sideline rail for the entire rally. All decisions come from clip time,
 * so seeking, slow motion and pausing cannot change the camera path. */
export function broadcastCamera(
  media: MotionMedia,
  frameTime: number,
  hits: readonly Contact[],
  w: number,
  h: number,
  angle: number,
  orbit: boolean,
  zoom: boolean,
): CourtCamera {
  const base = { turn: angle, height: 23, screenX: w / 2, screenY: h * 0.56, light: 1 }
  const shot = orbit ? plan(media, hits) : null
  if (!shot?.points.length)
    return { ...base, distance: fitDistance({ ...base, zoom: 1 }, w, h) / (zoom ? 1.28 : 1) }
  const { points } = shot
  const at = Math.min(points.length - 1, Math.max(0, frameTime))
  const target = gaze(points, at)
  const look = {
    x: 14 * Math.tanh(target.x / 14) * (zoom ? 0.72 : 0.54),
    y: 9 * Math.tanh(target.y / 9) * (zoom ? 0.6 : 0.46),
  }
  const high = ease((target.z - 3) / 4.5)
  const room = Math.max((13 * h) / 1700, (h * (zoom ? 16.5 : 21)) / w, zoom ? 9.2 : 11.6)
  const distance = (1700 * clearance(shot.reserve, at, room, zoom)) / h
  const theta = (angle * Math.PI) / 180
  const across = look.x * Math.cos(theta) + look.y * Math.sin(theta)
  const pan = (Math.atan2(0.5 * across, distance) * 180) / Math.PI
  return {
    ...base,
    look,
    turn: angle - pan,
    height: zoom ? 16 : 19,
    distance,
    screenY: h * (0.635 + 0.13 * high),
  }
}
