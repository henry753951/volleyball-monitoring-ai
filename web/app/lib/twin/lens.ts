import * as T from 'three'
import type { MotionPerson } from '~/utils/replay/motionLayers'

const lines = [0, 6, 9, 12, 18, 18, 12, 9, 6, 0]
export interface Lens {
  eye: T.Vector3
  rotation: T.Quaternion
  focal: number
  rms: number
}
type Mark = { x: number; y: number }
const origin = new T.Vector3(9, 0, 4.5)
const basis = (p: number[]) => new T.Quaternion().setFromEuler(new T.Euler(p[0], p[1], p[2], 'ZXY'))
const translation = (p: number[]) => new T.Vector3(p[3], p[4], p[5])
function solve(a: number[][]) {
  const n = a.length
  for (let k = 0; k < n; k++) {
    let pivot = k
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i]![k]!) > Math.abs(a[pivot]![k]!)) pivot = i
    const row = a[pivot]!
    a[pivot] = a[k]!
    a[k] = row
    const d = row[k]!
    if (Math.abs(d) < 1e-12) return null
    for (let j = k; j <= n; j++) row[j] = row[j]! / d
    for (let i = 0; i < n; i++) {
      if (i === k) continue
      const r = a[i]!,
        factor = r[k]!
      for (let j = k; j <= n; j++) r[j] = r[j]! - factor * row[j]!
    }
  }
  return a.map(r => r[n]!)
}

/** Fit a pinhole camera to the 10 measured floor intersections. Principal point at
 * frame centre, square pixels. Do not use the interpolated edge marks as evidence.
 * Units for residuals and focal length are fractions of source image width. */
export function solveLens(points: Map<number, Mark>, aspect: number): Lens | null {
  const marks = lines.flatMap((x, i) => {
    const q = points.get(i)
    return q
      ? [
          {
            at: new T.Vector3(x, 0, i < 5 ? 0 : 9).sub(origin),
            u: q.x / 65535 - 0.5,
            v: (0.5 - q.y / 65535) / aspect,
          },
        ]
      : []
  })
  if ([false, true].some(near => marks.filter(m => m.at.z > 0 === near).length < 3)) return null
  const residual = (p: number[]) => {
    const q = basis(p),
      shift = translation(p)
    return marks.flatMap(m => {
      const a = m.at.clone().applyQuaternion(q).add(shift)
      return [(-p[6]! * a.x) / a.z - m.u, (-p[6]! * a.y) / a.z - m.v]
    })
  }
  let p = [0.065, 0, 0, 0, -3, -22, 0.96]
  for (let pass = 0; pass < 15; pass++) {
    const r = residual(p)
    const columns = p.map((_, i) =>
      residual(p.map((v, j) => (i === j ? v + 0.00001 : v))).map((v, j) => (v - r[j]!) * 1e5),
    )
    const weights = r.map(v => 1 / (1 + (v / (pass < 4 ? 0.06 : 0.006)) ** 2))
    const prod = (a: number[], b: number[]) => a.reduce((s, x, k) => s + x * b[k]! * weights[k]!, 0)
    const delta = solve(
      columns.map((a, i) => [
        ...columns.map((b, j) => prod(a, b) + (i === j ? 1e-8 : 0)),
        -prod(a, r),
      ]),
    )
    if (!delta) return null
    const gain = Math.min(
      1,
      8 / Math.max(1, Math.abs(delta[5]!)),
      0.3 / Math.max(0.001, Math.abs(delta[6]!)),
    )
    p = p.map((v, i) => v + gain * delta[i]!)
    if (Math.hypot(...delta) < 1e-7) break
  }
  const rms = Math.hypot(...residual(p)) / Math.sqrt(marks.length)
  const rotation = basis(p).invert()
  const eye = origin.clone().sub(translation(p).applyQuaternion(rotation))
  const focal = p[6]!
  if (!(rms < 0.012 && focal > 0.28 && focal < 5 && eye.y > 1 && eye.y < 40 && eye.z > 9))
    return null
  return { eye, rotation, focal, rms }
}
export function sensor(lens: Lens, at: T.Vector3) {
  const a = at.clone().sub(lens.eye).applyQuaternion(lens.rotation.clone().invert())
  return { x: 0.5 - (lens.focal * a.x) / a.z, y: (lens.focal * a.y) / a.z }
}

/** Reconcile a pose with the shot using torso and ankles, with the jump height
 * held fixed. This is a rendering offset only. Avoid using a moving wrist as a root. */
export function place(lens: Lens, p: MotionPerson, width: number, height: number) {
  const offset = new T.Vector3()
  if (!p.xyz || !p.ground) return offset
  const rot = lens.rotation.clone().invert()
  let xx = 0,
    zz = 0,
    xz = 0,
    xr = 0,
    zr = 0
  for (const id of [5, 6, 11, 12, 13, 14, 15, 16]) {
    const uv = p.uv[id],
      joint = p.xyz[id]
    if (!uv || !joint) continue
    const rel = new T.Vector3(joint[0], joint[2], joint[1]).sub(lens.eye)
    const q = rel.clone().applyQuaternion(rot)
    const u = (uv[0]! - 0.5 * width) / (lens.focal * width),
      v = (0.5 * height - uv[1]!) / (lens.focal * width)
    const w = id < 13 ? 1 : 0.65
    for (const [r, n] of [
      [q.x + u * q.z, new T.Vector3(1, 0, u)],
      [q.y + v * q.z, new T.Vector3(0, 1, v)],
    ] as const) {
      n.applyQuaternion(lens.rotation)
      xx += w * n.x * n.x
      zz += w * n.z * n.z
      xz += w * n.x * n.z
      xr -= w * r * n.x
      zr -= w * r * n.z
    }
  }
  const d = xx * zz - xz * xz
  if (d < 1e-6) return offset
  return offset.set((xr * zz - zr * xz) / d, 0, (zr * xx - xr * xz) / d).clampLength(0, 5)
}

export interface Crop {
  x: number
  top: number
  width: number
  height: number
}
export interface Take {
  lens: Lens
  crop: Crop
  imageBall?: Mark
}

/** Lock the turn to the plane of the held contact. The film editor owns both
 * the pan and zoom. Reproject its crop centre onto that plane instead of
 * independently chasing the falling player or every observed ball position. */
export function orbitFrame(take: Take, anchor: T.Vector3, w: number, h: number, follow: number) {
  const { lens, crop } = take
  const start = anchor.clone().sub(lens.eye).applyQuaternion(lens.rotation.clone().invert())
  const metresPerPixel = -start.z / (lens.focal * crop.width)
  const centre = new T.Vector3(
    ((w - crop.width) * 0.5 - crop.x) * metresPerPixel,
    (crop.top + (crop.height - h) * 0.5) * metresPerPixel,
    start.z,
  )
    .applyQuaternion(lens.rotation)
    .add(lens.eye)
  return { focus: anchor.clone().lerp(centre, follow), span: h * metresPerPixel }
}

/** Follow the framed subject, not a line between the camera positions. Depth
 * and projected pixels/metre both change by a constant ratio along the path.
 * This avoids a final rush towards the subject on a long dolly. */
export function fromFilm(
  camera: T.PerspectiveCamera,
  subject: T.Vector3,
  take: Take,
  w: number,
  h: number,
  t: number,
) {
  const { lens, crop } = take
  const end = subject
    .clone()
    .sub(camera.position)
    .applyQuaternion(camera.quaternion.clone().invert())
  const start = subject.clone().sub(lens.eye).applyQuaternion(lens.rotation.clone().invert())
  if (start.z >= 0 || end.z >= 0) return
  t = T.MathUtils.clamp(t, 0, 1)
  const f0 = lens.focal * crop.width
  const f1 = h / (2 * Math.tan((camera.fov * Math.PI) / 360))
  const scale0 = f0 / -start.z
  const scale1 = f1 / -end.z
  const depth = -start.z * Math.pow(end.z / start.z, t)
  const scale = scale0 * Math.pow(scale1 / scale0, t)
  const f = depth * scale
  // Interpolate the anchor in pixels. A camera-space lerp would drag an
  // off-centre player sideways as the focal length and depth change.
  const ray = new T.Vector3(
    T.MathUtils.lerp(start.x * scale0, end.x * scale1, t) / scale,
    T.MathUtils.lerp(start.y * scale0, end.y * scale1, t) / scale,
    -depth,
  )
  camera.quaternion.slerp(lens.rotation, 1 - t)
  camera.position.copy(subject).sub(ray.applyQuaternion(camera.quaternion))
  camera.fov = (Math.atan(h / (2 * f)) * 360) / Math.PI
  camera.updateProjectionMatrix()
  camera.projectionMatrix.elements[8] = (1 - t) * (1 - (2 * crop.x + crop.width) / w)
  camera.projectionMatrix.elements[9] = (1 - t) * ((2 * crop.top + crop.height) / h - 1)
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  camera.updateMatrixWorld()
}

/** A bounded screen-space registration while the video is still visible.
 * Keep depth, body proportions and the original Mono trajectory unchanged. */
export function register(lens: Lens, at: T.Vector3, u: number, v: number) {
  const q = at.clone().sub(lens.eye).applyQuaternion(lens.rotation.clone().invert())
  return new T.Vector3((-u * q.z) / lens.focal - q.x, (-v * q.z) / lens.focal - q.y, 0)
    .clampLength(0, 0.75)
    .applyQuaternion(lens.rotation)
}

/** During the turn, perspective can take the ball outside even a well-framed
 * video crop. Pan the frustum only, never zoom or roll. The hitter gives way
 * to the flight before the dissolve onto the exactly aligned film. */
export function guardOrbit(
  camera: T.PerspectiveCamera,
  joints: T.Vector3[],
  ball: T.Vector3 | null,
  orbit: number,
) {
  if (orbit <= 0) return
  const body = T.MathUtils.smootherstep(orbit, 0.13, 0.62)
  const sphere = T.MathUtils.smootherstep(orbit, 0, 0.16)
  const range = new T.Box2()
  const projected = new T.Vector3()
  if (body > 0)
    for (const joint of joints) {
      projected.copy(joint).project(camera)
      if (projected.z < 1) range.expandByPoint(new T.Vector2(projected.x, projected.y))
    }
  const centre = ball?.clone().project(camera)
  // A ball that flies past beside the camera is all over the place for a moment: let it go.
  const depth = ball ? -ball.clone().applyMatrix4(camera.matrixWorldInverse).z : 0
  const near = T.MathUtils.smoothstep(depth, 0.8, 3.2)
  // A quadratic shoulder starts the correction gently before the safe edge.
  function beyond(v: number) {
    const d = v - 0.76
    return d <= 0 ? 0 : d < 0.28 ? (d * d) / 0.56 : d - 0.14
  }
  function pan(axis: 'x' | 'y') {
    const shift = body * (beyond(range.max[axis]) - beyond(-range.min[axis]))
    if (!centre || centre.z >= 1) return shift
    const offset = centre[axis] - shift
    const lost = T.MathUtils.smoothstep(Math.abs(offset), 1.3, 2.2)
    return shift + sphere * near * (1 - lost) * (beyond(offset) - beyond(-offset))
  }
  const x = pan('x'),
    y = pan('y')
  if (!x && !y) return
  camera.projectionMatrix.elements[8] += x
  camera.projectionMatrix.elements[9] += y
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
