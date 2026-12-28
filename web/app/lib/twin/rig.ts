import * as T from 'three'
import { COUNT, followers, REST, SIDES, skeleton } from './bones'
import { uniform, type XYZ } from './dress'
import { sculpt } from './figure'
import { matte } from './finish'

const up = new T.Vector3(0, 0, 1)
const hand = Array.from({ length: 19 }, (_, i) => (i === 18 ? 0.7 : i < 3 ? 0 : 0.12))

function basis(left: T.Vector3, vertical: T.Vector3, fallback: T.Quaternion) {
  const back = vertical.clone().cross(left)
  if (back.lengthSq() < 1e-7) return fallback.clone()
  back.normalize()
  const x = back.clone().cross(vertical).normalize()
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, back, vertical))
}

/** Retarget COCO-17 to the flat, Z-up rig from volley-sim2real.
 * Head, finger curl, toe pitch and rotations about a limb are estimates. */
export function createAthlete(color: string) {
  const height = 1.86
  const body = skeleton(height, i => REST[i]!.map(v => (v * height) / 1800) as XYZ)
  const { rest } = body
  const bones = Array.from({ length: COUNT }, () => new T.Bone())
  const follow = followers(bones, body)
  const { geometry } = sculpt(body, uniform(color))
  const pigment = new T.Color(color)
  const colors = geometry.getAttribute('color')
  const shirt: number[] = []
  for (let i = 0; i < colors.count; i++) {
    if (
      Math.abs(colors.getX(i) - pigment.r) +
        Math.abs(colors.getY(i) - pigment.g) +
        Math.abs(colors.getZ(i) - pigment.b) <
      0.00001
    )
      shirt.push(i)
  }
  const ink = new T.Color('#fff')
  function kit(next: string) {
    if (next === color || !/^#[\da-f]{6}$/i.test(next)) return
    pigment.set(next)
    ink.set(pigment.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5 ? '#0b1729' : '#ffffff')
    for (const i of shirt) colors.setXYZ(i, pigment.r, pigment.g, pigment.b)
    colors.needsUpdate = true
    color = next
  }
  const mesh = new T.SkinnedMesh(
    geometry,
    matte(null, ink, { quiet: { value: 0 }, glow: { value: 0 } }),
  )
  mesh.frustumCulled = false
  const group = new T.Group()
  group.rotation.x = -Math.PI / 2
  group.add(mesh, ...bones)
  mesh.bind(
    new T.Skeleton(
      bones,
      follow.home.map(p => new T.Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
    ),
    new T.Matrix4(),
  )
  function set(i: number, p: T.Vector3, q: T.Quaternion) {
    bones[i]!.position.copy(p)
    bones[i]!.quaternion.copy(q)
  }
  function offset(i: number, parent: number, q: T.Quaternion) {
    return rest[i]!.clone().sub(rest[parent]!).applyQuaternion(q).add(bones[parent]!.position)
  }
  function limb(i: number, child: number, target: T.Vector3, base: T.Quaternion) {
    const bone = bones[i]!,
      v = rest[child]!.clone().sub(rest[i]!).applyQuaternion(base)
    const delta = target.clone().sub(bone.position)
    const length = T.MathUtils.clamp(delta.length(), v.length() * 0.82, v.length() * 1.22)
    if (delta.lengthSq() < 1e-7) delta.copy(v)
    bone.quaternion.setFromUnitVectors(v.normalize(), delta.normalize()).multiply(base)
    set(child, delta.multiplyScalar(length).add(bone.position), bone.quaternion)
  }
  function pose(joints: number[][], ground: number[]) {
    const points = joints.map(p => new T.Vector3(p[0]! - ground[0]!, ground[1]! - p[1]!, p[2]!))
    const mid = (i: number) => points[i]!.clone().lerp(points[i + 1]!, 0.5)
    const left = (i: number) => points[i]!.clone().sub(points[i + 1]!)
    const hips = mid(11),
      shoulders = mid(5)
    const axis = shoulders.clone().sub(hips).normalize()
    const pelvis = basis(left(11), up, new T.Quaternion())
    const chest = basis(left(5), axis, pelvis)
    const head = basis(left(3), axis, chest)
    const root = hips
      .clone()
      .addScaledVector(axis, 0.09)
      .add(new T.Vector3(0, 0.026, 0).applyQuaternion(pelvis))
    set(0, root, pelvis)
    for (const i of [1, 2, 3]) {
      const t = rest[i]!.z / rest[8]!.z
      set(i, root.clone().lerp(shoulders, t), pelvis.clone().slerp(chest, Math.min(1, t * 2.3)))
    }
    set(4, shoulders.clone().addScaledVector(axis, 0.032), chest)
    set(5, offset(5, 4, chest), chest.clone().slerp(head, 0.5))
    set(6, offset(6, 4, chest).lerp(mid(3), 0.42), head)
    SIDES.forEach((side, k) => {
      const { arm, fore, hand, clavicle, thigh, shin, foot, toe } = side
      set(clavicle, offset(clavicle, 3, chest), chest)
      set(arm, offset(arm, 4, chest).lerp(points[5 + k]!, 0.6), chest)
      limb(arm, fore, points[7 + k]!, chest)
      limb(fore, hand, points[9 + k]!, bones[arm]!.quaternion)
      set(thigh, offset(thigh, 0, pelvis).lerp(points[11 + k]!, 0.6), pelvis)
      limb(thigh, shin, points[13 + k]!, pelvis)
      limb(shin, foot, points[15 + k]!, bones[thigh]!.quaternion)
      const pitch = T.MathUtils.clamp((bones[foot]!.position.z - 0.1) * 1.3, 0, 0.65)
      const shoe = pelvis
        .clone()
        .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), pitch))
      bones[foot]!.quaternion.copy(shoe)
      set(toe, offset(toe, foot, shoe), shoe)
    })
    follow.limbs()
    follow.fingers([hand, hand])
  }
  return { group, mesh, pose, kit }
}
