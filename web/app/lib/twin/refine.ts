import type { HighlightScript } from '~/utils/replay/highlightScript'
import type { HighlightFlight } from '~/utils/replay/rallyHighlight'
import {
  inPicture,
  motionPerson,
  smoothedPerson,
  type MotionPerson,
  type MotionFrame,
} from '~/utils/replay/motionLayers'

export interface Contact {
  frame: number
  trackId: number | null
  group?: string
  ball?: { x: number; y: number } | null
}
export interface Edit extends HighlightFlight {
  script: HighlightScript
  /** Seconds of the film. */
  at: number
  frameTime?: number
  /** How far the hold at the deciding contact has come. */
  impact?: number
  /** The hold is over. */
  struck?: boolean
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function ease(x: number) {
  const v = Math.max(0, Math.min(1, x))
  return v * v * (3 - 2 * v)
}
const length = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!))
const delta = (a: number[], b: number[]) => a.map((v, i) => v - b[i]!)
const plus = (a: number[], b: number[], s = 1) => a.map((v, i) => v + s * b[i]!)
const unit = (v: number[]) => v.map(c => c / Math.max(0.0001, Math.hypot(...v)))
const between = (a: number[], b: number[], k: number) => a.map((v, i) => mix(v, b[i]!, k))
const median = (a: number[]) => a.sort((a, b) => a - b)[a.length >> 1]!
const cache = new WeakMap<MotionPerson, MotionPerson>()

/** Centred, robust local line fit. Its intercept preserves uniform motion even
 * at a clip edge. Reweight depth outliers independently from the other axes. */
export function fit(rows: { t: number; v: number }[], scale: number) {
  if (!rows.length) return 0
  const center = median(rows.map(q => q.v))
  let intercept = center,
    slope = 0
  for (let pass = 0; pass < 3; pass++) {
    let a = 0,
      b = 0,
      c = 0,
      d = 0,
      e = 0
    for (const { t, v } of rows) {
      const residual = (v - intercept - slope * t) / scale
      const w = 1 / ((1 + t * t * 0.07) * (1 + residual * residual))
      a += w
      b += t * w
      c += t * t * w
      d += w * v
      e += t * w * v
    }
    const den = a * c - b * b
    if (den < 1e-9) return center
    slope = (a * e - b * d) / den
    intercept = (c * d - b * e) / den
  }
  return intercept
}

/** Rendering only. The original track, ground observations and scores stay immutable. */
export function stablePose(frames: MotionFrame[], index: number, p: MotionPerson) {
  const prior = cache.get(p)
  if (prior) return prior
  const raw = smoothedPerson(frames, index, p)
  // The engine saw the whole track: feet, bones and jumps are right already.
  if (p.steady && p.ground) {
    const result = { ...raw, ground: p.ground, xyz: p.xyz }
    cache.set(p, result)
    return result
  }
  if (!p.xyz || p.xyz.length < 17 || !p.ground) return raw
  const rows = [{ t: 0, q: p }]
  for (const step of [-1, 1]) {
    for (let k = 1; k <= 6; k++) {
      const t = k * step
      const q = frames[index + t]?.people.find(other => other.sourceId === p.sourceId)
      if (
        !q?.ground ||
        !q.xyz ||
        q.xyz.length < 17 ||
        (p.id != null && q.id != null && q.id !== p.id)
      )
        break
      if (Math.abs(q.box[0]! - p.box[0]!) > Math.max(150, k * 48)) break
      rows.push({ t, q })
    }
  }
  const ground = p.ground.map((v, i) =>
    i === 2
      ? v
      : fit(
          rows.map(({ t, q }) => ({ t, v: q.ground![i]! })),
          i === 0 ? 0.26 : 0.45,
        ),
  )
  const short = rows.filter(r => Math.abs(r.t) <= 2)
  // Fit lift separately from joint articulation. Removing the local quadratic
  // before fitting a line prevents shifting the apex near a track boundary.
  const liftSamples = short
    .flatMap(({ q, t }) => (q.height == null ? [] : [{ t, v: q.height }]))
    .sort((a, b) => a.t - b.t)
  const curves = liftSamples.slice(1, -1).flatMap(({ t, v }, i) => {
    const a = liftSamples[i]!,
      b = liftSamples[i + 2]!
    return a.t === t - 1 && b.t === t + 1 ? [v - (a.v + b.v) * 0.5] : []
  })
  const curve = p.airborne && curves.length ? Math.max(0, Math.min(0.012, median(curves))) : 0
  const lift =
    p.airborne && p.height != null
      ? Math.max(
          0,
          fit(
            liftSamples.map(({ v, t }) => ({ v: v + curve * t * t, t })),
            0.08,
          ),
        )
      : (p.height ?? 0)
  const xyz = p.xyz.map((point, j) =>
    point.map((_, i) => {
      const samples = short.map(({ q, t }) => ({
        t,
        v: q.xyz![j]![i]! - q.ground![i]! + (i === 2 ? lift - (q.height ?? 0) : 0),
      }))
      // A wrist can reverse direction in a single frame. Retain that peak.
      const wrist = j === 9 || j === 10
      const mean = fit(samples, wrist ? 0.24 : 0.115)
      return ground[i]! + mix(mean, samples[0]!.v, wrist ? 0.54 : 0.1)
    }),
  )
  // Constrain the chain about the hip, keeping observed flexion. A planted
  // foot may slide a few cm, but cannot tunnel under the floor.
  for (const j of [0, 1]) {
    for (const [a, b, lo, hi] of [
      [5, 7, 0.22, 0.37],
      [7, 9, 0.2, 0.34],
      [11, 13, 0.36, 0.55],
      [13, 15, 0.33, 0.55],
    ] as const) {
      const start = xyz[a + j]!,
        end = xyz[b + j]!
      const l = length(start, end)
      if (l > 1e-4) xyz[b + j] = plus(start, unit(delta(end, start)), Math.min(hi, Math.max(lo, l)))
    }
    const ankle = xyz[15 + j]!
    if (!p.airborne && ankle[2]! < 0.145) {
      ankle[2] = mix(0.089, ankle[2]!, ease((ankle[2]! - 0.105) / 0.04))
    }
    ankle[2] = Math.max(0.078, ankle[2]!)
  }
  const foot =
    p.foot?.map((v, i) => {
      const valid = rows.flatMap(({ t, q }) => (q.foot ? [{ t, v: q.foot[i]! }] : []))
      return valid.length >= 3 ? fit(valid, 10) : v
    }) ?? null
  const result = { ...raw, ground, xyz, foot }
  cache.set(p, result)
  return result
}

/** The arm with the hand around the ball. */
const REACH_M = 0.875
/** In heights of the player, in the picture. */
export const IN_REACH = 0.8

interface Lock {
  side: number
  offset: number[]
  lift: number
  target: number[]
}

/** Associate in the source image first. A large depth residual alone must not
 * cause a different player or the opposite wrist to take the ball. */
function contactLock(
  frames: MotionFrame[],
  hit: Contact,
  width: number,
  height: number,
): Lock | null {
  const p = motionPerson(frames, hit.frame, hit.trackId)
  const ball = frames[hit.frame]?.ball
  if (
    !p?.xyz ||
    !inPicture(p) ||
    !ball ||
    !hit.ball ||
    !p.ground ||
    !['serve', 'attack', 'block'].includes(hit.group ?? '')
  )
    return null
  if (!p.uv[9] || !p.uv[10] || p.xyz.length < 17) return null
  const pose = stablePose(frames, hit.frame, p)
  const target = [hit.ball.x * width, hit.ball.y * height]
  const dist = [9, 10].map(i => length(p.uv[i]!, target))
  const side = dist[0]! < dist[1]! ? 0 : 1
  if (dist[side]! > Math.max(18, (p.box[3]! - p.box[1]!) * IN_REACH)) return null
  const wrist = pose.xyz![9 + side]!,
    shoulder = pose.xyz![5 + side]!
  const deltaZ = ball[2]! - shoulder[2]!
  // Within reach the arm alone does it, and the player stays where they were seen.
  const reached = length(ball, shoulder) <= REACH_M
  const offset = reached ? [0, 0, 0] : delta(ball, wrist)
  // Reliable image alignment limits longitudinal adjustment. Depth is weak
  // in the monocular fit. Reject implausible associations instead of snapping.
  if (Math.abs(offset[0]!) > 0.93 || Math.abs(offset[1]!) > 4.35 || deltaZ > 1.4 || deltaZ < -0.68)
    return null
  offset[0] = Math.max(-0.48, Math.min(0.48, offset[0]! * 0.72))
  offset[1] = offset[1]! * 0.97
  offset[2] = 0
  const lift = p.airborne
    ? Math.min(0.24, Math.max(0, length(plus(shoulder, offset), ball) - REACH_M))
    : 0
  const lock = { side, offset, lift, target: ball }
  return lock
}

/** A bounded two-link IK solve in the original elbow plane. Move the root
 * gently over the approach and landing, leave the Mono samples untouched. */
function align(
  frames: MotionFrame[],
  index: number,
  p: MotionPerson,
  hit: Contact | undefined,
  width = 1920,
  height = 1080,
) {
  const pose = stablePose(frames, index, p)
  if (!hit || !pose.xyz || !pose.ground || Math.abs(hit.frame - index) > 25) return pose
  const at = motionPerson(frames, hit.frame, hit.trackId)
  if (at?.sourceId !== p.sourceId || (p.id != null && p.id !== hit.trackId)) return pose
  const lock = contactLock(frames, hit, width, height)
  if (!lock) return pose
  const dt = Math.abs(hit.frame - index)
  const shift = lock.offset.map(n => n * ease(1 - dt / 25))
  const ground = plus(pose.ground, shift)
  shift[2] = lock.lift * ease(1 - dt / 9) * ease((pose.height ?? 0) / 0.18)
  const xyz = pose.xyz.map(j => plus(j, shift))
  const { side, target } = lock
  // An arm that has a long way to go gets more time, or it would jump.
  const span = 4 + Math.min(8, 8 * length(xyz[9 + side]!, target))
  if (dt < span) {
    const shoulder = xyz[5 + side]!,
      elbow = xyz[7 + side]!,
      wrist = xyz[9 + side]!
    const along = unit(delta(target, shoulder))
    const reach = Math.max(0.1, Math.min(0.655, length(target, shoulder) - 0.22))
    const end = plus(shoulder, along, reach)
    const bend = delta(elbow, shoulder)
    const projection = bend.reduce((s, v, k) => s + v * along[k]!, 0)
    const perp = unit(plus(bend, along, -projection))
    const mid = plus(
      between(shoulder, end, 0.515),
      perp,
      Math.sqrt(Math.max(0, 0.34 ** 2 - (reach * 0.515) ** 2)),
    )
    const weight = ease(1 - dt / span)
    xyz[7 + side] = between(elbow, mid, weight)
    xyz[9 + side] = between(wrist, end, weight)
  }
  return { ...pose, ground, xyz }
}

// A freeze has the same actor, contact and calibration on every camera tick.
// Cache only the most recent association for each immutable source pose.
const registered = new WeakMap<MotionPerson, { key: string; pose: MotionPerson }>()
export function alignedPose(
  frames: MotionFrame[],
  index: number,
  p: MotionPerson,
  hit: Contact | undefined,
  width = 1920,
  height = 1080,
) {
  if (!hit || Math.abs(hit.frame - index) > 25) return stablePose(frames, index, p)
  const key = [
    index,
    hit.frame,
    hit.trackId,
    hit.group,
    hit.ball?.x,
    hit.ball?.y,
    width,
    height,
  ].join('/')
  const saved = registered.get(p)
  if (saved?.key === key) return saved.pose
  const pose = align(frames, index, p, hit, width, height)
  registered.set(p, { key, pose })
  return pose
}

/** Only interpolate between consecutive samples of the same person. Reject
 * implausible jumps before stabilization can smooth over an ID switch. */
export function samplePose(
  frames: MotionFrame[],
  index: number,
  p: MotionPerson,
  at: number,
  hit?: Contact,
  width = 1920,
  height = 1080,
  smooth = true,
): MotionPerson {
  const first = smooth ? alignedPose(frames, index, p, hit, width, height) : p
  const neighbor = at < index ? index - 1 : index + 1
  if (at === index) return first
  return interpolatePose(frames, index, neighbor, at, p, first, hit, width, height, smooth) ?? first
}

/** Full-court display only. A short 3D outage may still have uninterrupted 2D
 * tracking. Require both endpoints, the same identity throughout and plausible
 * motion. Do not create a new measurement or make an impact eligible. */
export function bridgeCourtPose(frames: MotionFrame[], index: number, p: MotionPerson, at: number) {
  if (p.id === null || p.sourceId < 0 || p.ground || p.xyz) return null
  function endpoint(step: number) {
    for (let i = 1; i <= 3; i++) {
      const frame = index + step * i
      const person = frames[frame]?.people.find(q => q.id === p.id && q.sourceId === p.sourceId)
      if (!person) return null
      if (person.ground && person.xyz) return { frame, person }
    }
    return null
  }
  const a = endpoint(-1),
    b = endpoint(1)
  if (!a || !b || b.frame - a.frame > 4) return null
  return interpolatePose(
    frames,
    a.frame,
    b.frame,
    at,
    a.person,
    stablePose(frames, a.frame, a.person),
  )
}

function interpolatePose(
  frames: MotionFrame[],
  index: number,
  neighbor: number,
  at: number,
  p: MotionPerson,
  first: MotionPerson,
  hit?: Contact,
  width = 1920,
  height = 1080,
  smooth = true,
): MotionPerson | null {
  const t = (at - index) / (neighbor - index)
  if (
    !(t >= 0 && t <= 1) ||
    p.id === null ||
    p.sourceId < 0 ||
    !p.ground ||
    !p.xyz ||
    p.xyz.length !== 17 ||
    !first.xyz ||
    !first.ground
  )
    return null
  const q = frames[neighbor]?.people.find(
    other => other.sourceId === p.sourceId && other.id === p.id,
  )
  if (!q?.ground || q.xyz?.length !== 17) return null
  const dx = p.ground[0]! - q.ground[0]!
  const depth = p.ground[1]! - q.ground[1]!
  // A block seen edge-on can move every raw joint by the same depth error.
  // Only discount that common translation when both IDs, the filmed torso
  // and the corrected ground agree. Never bridge a lateral track jump.
  const net =
    smooth &&
    Math.abs(depth) > 0.65 &&
    hit?.group === 'block' &&
    hit.trackId === p.id &&
    Math.abs(hit.frame - index) <= 4 &&
    Math.abs(hit.frame - neighbor) <= 4 &&
    Math.abs(depth) <= 1.2 &&
    Math.abs(dx) < 0.22 &&
    [5, 6, 11, 12].every(
      i =>
        p.uv[i] &&
        q.uv[i] &&
        length(p.uv[i]!, q.uv[i]!) < Math.max(6, (p.box[3]! - p.box[1]!) * 0.12),
    )
  if (!net && Math.hypot(dx, depth) > 0.85) return null
  for (let j = 0; j < 17; j++) {
    const a = p.xyz[j]!,
      b = q.xyz[j]!
    const distance = Math.hypot(a[0]! - b[0]!, a[1]! - b[1]! - (net ? depth : 0), a[2]! - b[2]!)
    if (!(distance <= (j === 9 || j === 10 ? 1.2 : 0.92))) return null
  }
  const second = smooth ? alignedPose(frames, neighbor, q, hit, width, height) : q
  if (!second.ground || !second.xyz || length(first.ground, second.ground) > (net ? 0.38 : 0.85))
    return null
  if (t === 1) return second
  return {
    ...first,
    ground: between(first.ground, second.ground, t),
    xyz: first.xyz.map((v, j) => between(v, second.xyz![j]!, t)),
  }
}
