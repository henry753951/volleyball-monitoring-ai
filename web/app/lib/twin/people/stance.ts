/**
 * From the 17 joints that the engine measured to the turn of every bone of a person.
 *
 * Joints lie where they were measured; a limb is drawn out along itself to reach them. How a limb
 * rolls about itself is not measured. It follows from the plane in which knee or elbow bend, and
 * from where a palm looks in volleyball. Every picture is worked out by itself, so that a jump in
 * the film leaves nothing behind.
 */
import * as T from 'three'
import type { Point } from './album'

const { clamp, smoothstep, lerp } = T.MathUtils
const vector = () => new T.Vector3()
const turn = () => new T.Quaternion()

/** Places in the list of 22 joints of a person; shoulder and hip side of the engine's list. */
const [HIPS, WAIST, RIBS, CHEST, NECK, HEAD] = [0, 1, 2, 3, 4, 5]
const LIMBS = [
  { name: 'l', clavicle: 6, arm: 7, fore: 8, hand: 9, thigh: 14, shin: 15, foot: 16, ball: 17 },
  { name: 'r', clavicle: 10, arm: 11, fore: 12, hand: 13, thigh: 18, shin: 19, foot: 20, ball: 21 },
] as const
/** How much of the roll of a limb its three bones take, from the body outwards. */
const ROLL = [0.12, 0.5, 0.88]
/** Bend of the three joints of a finger in degrees: at ease, and with an open hand. */
const EASE = [24, 34, 20]
const OPEN = [4, 9, 5]
const DEG = Math.PI / 180

/** The turn that has its third axis along `along` and its first as near to `side` as possible. */
const [ax, ay, az] = [vector(), vector(), vector()]
const axes = new T.Matrix4()
function frame(out: T.Quaternion, along: T.Vector3, side: T.Vector3) {
  az.copy(along).normalize()
  ax.copy(side).addScaledVector(az, -side.dot(az))
  if (ax.lengthSq() < 1e-8) ax.set(az.z, 0, -az.x)
  if (ax.lengthSq() < 1e-8) ax.set(1, 0, 0)
  ax.normalize()
  ay.crossVectors(az, ax)
  return out.setFromRotationMatrix(axes.makeBasis(ax, ay, az))
}
/** Turns no further than `most` away from `from`. */
function within(out: T.Quaternion, from: T.Quaternion, most: number) {
  const angle = from.angleTo(out)
  if (angle > most) out.slerp(from, 1 - most / angle)
}
/** From `from` to `to` about `axis`, all of them at right angles to it. */
const across = vector()
const angleAbout = (axis: T.Vector3, from: T.Vector3, to: T.Vector3) =>
  Math.atan2(across.crossVectors(from, to).dot(axis), from.dot(to))

/** A roll of nearly half a turn could as well go the other way round. It fades out before that. */
const calm = (angle: number, most: number) =>
  clamp(angle, -most, most) * smoothstep(Math.PI - Math.abs(angle), 0, 0.9)

export function createStance(
  rest: readonly Point[],
  fingers: readonly Point[][][],
  names: string[],
) {
  const id = new Map(names.map((name, i) => [name, i]))
  const home = rest.map(point => new T.Vector3(...point))
  const middle = (a: number, b: number) => home[a]!.clone().lerp(home[b]!, 0.5)
  const [homeHips, homeShoulders] = [middle(14, 18), middle(7, 11)]
  const homeTrunk = homeShoulders.clone().sub(homeHips)
  const right = new T.Vector3(1, 0, 0)
  const back = frame(turn(), homeTrunk, right).invert()

  /** What is known of a limb at rest, in the axes of the model. */
  const limbs = LIMBS.map((limb, s) => {
    const way = (a: number, b: number) => home[b]!.clone().sub(home[a]!)
    const [upper, fore] = [way(limb.arm, limb.fore), way(limb.fore, limb.hand)]
    const [thigh, shin] = [way(limb.thigh, limb.shin), way(limb.shin, limb.foot)]
    const elbow = upper.clone().cross(fore).normalize()
    // Out and forward: the opposite, where the way round is not clear, no arm can reach.
    const out = new T.Vector3(s ? 0.72 : -0.72, 0.66, -0.2).normalize()
    const level = turn().setFromUnitVectors(upper.clone().normalize(), out)
    const hand = fingers[s]!
    const along = hand[2]![0]!.map((v, k) => v - rest[limb.hand]![k]!) as Point
    const reach = new T.Vector3(...along).normalize()
    // Out of the palm: across the knuckles, on the side to which the fingers bend.
    const knuckles = new T.Vector3(...hand[1]![0]!).sub(new T.Vector3(...hand[4]![0]!))
    const palm = reach.clone().cross(knuckles).normalize()
    const joints = hand.map(finger => finger.map(point => new T.Vector3(...point)))
    const bone = (f: number, j: number) =>
      joints[f]![j + 1]!.clone().sub(joints[f]![j]!).normalize()
    const curled = bone(2, 2).dot(palm) - bone(2, 0).dot(palm)
    if (curled < 0) palm.negate()
    return {
      ...limb,
      way: { upper, fore, thigh, shin },
      elbow,
      out,
      level,
      palm,
      homeArm: frame(turn(), upper, elbow).invert(),
      homeFore: frame(turn(), fore, elbow).invert(),
      homeThigh: frame(turn(), thigh, right).invert(),
      homeShin: frame(turn(), shin, right).invert(),
      toes: way(limb.foot, limb.ball),
      size: [upper, fore, thigh, shin].map(part => part.length()) as [
        number,
        number,
        number,
        number,
      ],
      fingers: joints.map((points, f) =>
        [0, 1, 2].map(j => {
          const now = bone(f, j)
          const before = j ? bone(f, j - 1) : reach
          const hinge = now.clone().cross(palm).normalize()
          return {
            at: points[j]!,
            hinge,
            bend: Math.asin(clamp(before.clone().cross(now).dot(hinge), -1, 1)),
            id: id.get(`f${f + 1}${j + 1}_${limb.name}`)!,
          }
        }),
      ),
      id: (name: string) => id.get(`${name}_${limb.name}`)!,
    }
  })
  type Limb = (typeof limbs)[number]
  const ids = limbs.map(limb => ({
    clavicle: limb.id('clavicle'),
    shoulder: [limb.id('shA'), limb.id('shB')],
    upper: [limb.id('U0'), limb.id('U1'), limb.id('U2')],
    elbow: [limb.id('elA'), limb.id('elB')],
    fore: [limb.id('L0'), limb.id('L1'), limb.id('L2')],
    wrist: limb.id('wr'),
    hand: limb.id('hand'),
    hip: [limb.id('hipA'), limb.id('hipB')],
    thigh: [limb.id('T0'), limb.id('T1'), limb.id('T2')],
    knee: [limb.id('knA'), limb.id('knB')],
    shin: [limb.id('C0'), limb.id('C1'), limb.id('C2')],
    ankle: limb.id('an'),
    foot: limb.id('foot'),
    ball: limb.id('ball'),
  }))
  const trunkIds = ['pelvis', 'spine_01', 'spine_03', 'spine_05', 'neck_01', 'head'].map(name =>
    id.get(name)!,
  )
  const hairIds = ['hair1', 'hair2', 'hair3'].flatMap(name => id.get(name) ?? [])

  const at = home.map(point => point.clone())
  const q = home.map(turn)
  const points = Array.from({ length: 17 }, vector)
  const [hips, shoulders, trunk, side, v, w, n, bent, limbNow, lowNow] = Array.from(
    { length: 10 },
    vector,
  ) as [
    T.Vector3,
    T.Vector3,
    T.Vector3,
    T.Vector3,
    T.Vector3,
    T.Vector3,
    T.Vector3,
    T.Vector3,
    T.Vector3,
    T.Vector3,
  ]
  const [chest, swing, straight, roll, mixed, limit] = Array.from({ length: 6 }, turn) as [
    T.Quaternion,
    T.Quaternion,
    T.Quaternion,
    T.Quaternion,
    T.Quaternion,
    T.Quaternion,
  ]
  const matrix = new T.Matrix4()
  const drawn = new T.Matrix4()
  const shift = new T.Matrix4()
  let target: Float32Array

  /** The bone turns with `by` about `joint`, which lies at `place` now; drawn out along `along`. */
  function write(
    bone: number,
    by: T.Quaternion,
    place: T.Vector3,
    joint: T.Vector3,
    along?: T.Vector3,
    longer = 1,
  ) {
    matrix.makeRotationFromQuaternion(by)
    if (along && longer !== 1) {
      const { x, y, z } = along
      const k = (longer - 1) / along.lengthSq()
      drawn.set(
        1 + k * x * x,
        k * x * y,
        k * x * z,
        0,
        k * x * y,
        1 + k * y * y,
        k * y * z,
        0,
        k * x * z,
        k * y * z,
        1 + k * z * z,
        0,
        0,
        0,
        0,
        1,
      )
      matrix.multiply(drawn)
    }
    matrix.setPosition(place)
    matrix.multiply(shift.makeTranslation(-joint.x, -joint.y, -joint.z))
    matrix.toArray(target, 16 * bone)
  }
  const middleOf = (out: T.Vector3, a: number) => out.copy(points[a]!).lerp(points[a + 1]!, 0.5)

  function body() {
    middleOf(hips, 11)
    middleOf(shoulders, 5)
    trunk.subVectors(shoulders, hips)
    frame(chest, trunk, side.subVectors(points[6]!, points[5]!)).multiply(back)
    // The hips lie between the trunk and the legs, and take their own turn from the hip joints.
    v.set(0, 0, 1).applyQuaternion(chest).multiplyScalar(4)
    for (const [hip, knee] of [
      [11, 13],
      [12, 14],
    ] as const)
      v.addScaledVector(w.subVectors(points[hip]!, points[knee]!).normalize(), 0.5)
    frame(q[HIPS]!, v, side.subVectors(points[12]!, points[11]!))
    within(q[HIPS]!, chest, 50 * DEG)
    q[CHEST]!.copy(chest)
    q[WAIST]!.slerpQuaternions(q[HIPS]!, chest, 0.3)
    q[RIBS]!.slerpQuaternions(q[HIPS]!, chest, 0.65)
    at[HIPS]!.subVectors(home[HIPS]!, homeHips).applyQuaternion(q[HIPS]!).add(hips)
    at[CHEST]!.subVectors(home[CHEST]!, homeShoulders).applyQuaternion(chest).add(shoulders)
    // A back that is longer or shorter than at rest shares the difference out.
    for (const i of [WAIST, RIBS, CHEST]) {
      v.subVectors(home[i]!, home[i - 1]!)
        .applyQuaternion(q[i - 1]!)
        .add(at[i - 1]!)
      if (i === CHEST) w.subVectors(at[CHEST]!, v)
      else at[i]!.copy(v)
    }
    at[WAIST]!.addScaledVector(w, 0.2)
    at[RIBS]!.addScaledVector(w, 0.55)
    head()
    trunkIds.forEach((bone, i) => write(bone, q[i]!, at[i]!, home[i]!))
    for (const bone of hairIds) write(bone, q[HEAD]!, at[HEAD]!, home[HEAD]!)
  }
  function head() {
    // From between the ears to the nose; a nose lies a little lower than the ears.
    middleOf(v, 3)
    w.subVectors(points[0]!, v)
    side.subVectors(points[4]!, points[3]!)
    if (w.lengthSq() > 1e-5 && side.lengthSq() > 1e-5) {
      n.crossVectors(side, w)
      frame(q[HEAD]!, n, side).multiply(roll.setFromAxisAngle(right, 12 * DEG))
      within(q[HEAD]!, chest, 60 * DEG)
    } else q[HEAD]!.copy(chest)
    q[NECK]!.slerpQuaternions(chest, q[HEAD]!, 0.45)
    at[NECK]!.subVectors(home[NECK]!, home[CHEST]!).applyQuaternion(chest).add(at[CHEST]!)
    at[HEAD]!.subVectors(home[HEAD]!, home[NECK]!).applyQuaternion(q[NECK]!).add(at[NECK]!)
  }

  /** Roll about `along` from the hinge that the limb would have to the one its joint shows. */
  function rollOf(along: T.Vector3, hinge: T.Vector3, seen: T.Vector3, most: number) {
    const bend = seen.length()
    const sure = smoothstep(bend, 0.2, 0.85)
    if (!sure) return 0
    hinge.addScaledVector(along, -hinge.dot(along)).normalize()
    return calm(angleAbout(along, hinge, seen.divideScalar(bend)), most) * sure
  }

  function arm(limb: Limb, s: number) {
    const { clavicle, arm: up, fore, hand } = limb
    const bones = ids[s]!
    at[clavicle]!.subVectors(home[clavicle]!, home[CHEST]!).applyQuaternion(chest).add(at[CHEST]!)
    v.subVectors(home[up]!, home[clavicle]!)
    const collar = v.length()
    v.applyQuaternion(chest)
    w.copy(at[clavicle]!)
      .add(v)
      .lerp(points[5 + s]!, 0.7)
      .sub(at[clavicle]!)
    const wide = clamp(w.length(), collar * 0.88, collar * 1.15)
    v.normalize()
    w.normalize()
    q[clavicle]!.setFromUnitVectors(v, w).multiply(chest)
    within(q[clavicle]!, chest, 32 * DEG)
    v.subVectors(home[up]!, home[clavicle]!).normalize().applyQuaternion(q[clavicle]!)
    at[up]!.copy(at[clavicle]!).addScaledVector(v, wide)
    write(bones.clavicle, q[clavicle]!, at[clavicle]!, home[clavicle]!)

    limbNow.subVectors(points[7 + s]!, at[up]!)
    const longUp = clamp(limbNow.length() / limb.size[0], 0.8, 1.22)
    limbNow.normalize()
    at[fore]!.copy(at[up]!).addScaledVector(limbNow, longUp * limb.size[0])
    lowNow.subVectors(points[9 + s]!, at[fore]!)
    const longLow = clamp(lowNow.length() / limb.size[1], 0.8, 1.22)
    lowNow.normalize()
    at[hand]!.copy(at[fore]!).addScaledVector(lowNow, longLow * limb.size[1])

    v.copy(limb.out).applyQuaternion(q[clavicle]!)
    swing.setFromUnitVectors(v, limbNow).multiply(q[clavicle]!).multiply(limb.level)
    n.copy(limb.elbow).applyQuaternion(swing)
    const turned = rollOf(limbNow, n, bent.crossVectors(limbNow, lowNow), 125 * DEG)
    n.addScaledVector(limbNow, -n.dot(limbNow)).normalize().applyAxisAngle(limbNow, turned)
    frame(q[up]!, limbNow, n).multiply(limb.homeArm)
    frame(q[fore]!, lowNow, n).multiply(limb.homeFore)
    straight.setFromAxisAngle(limbNow, -turned).multiply(q[up]!)
    bones.shoulder.forEach((bone, k) =>
      write(bone, mixed.slerpQuaternions(q[clavicle]!, straight, (k + 1) / 3), at[up]!, home[up]!),
    )
    bones.upper.forEach((bone, k) => {
      roll.setFromAxisAngle(limbNow, -turned * (1 - ROLL[k]!))
      write(
        bone,
        mixed.multiplyQuaternions(roll, q[up]!),
        at[up]!,
        home[up]!,
        limb.way.upper,
        longUp,
      )
    })
    bones.elbow.forEach((bone, k) =>
      write(bone, mixed.slerpQuaternions(q[up]!, q[fore]!, (k + 1) / 3), at[fore]!, home[fore]!),
    )
    const [twist, open] = palmOf(limb, s)
    bones.fore.forEach((bone, k) => {
      roll.setFromAxisAngle(lowNow, twist * ROLL[k]!)
      mixed.multiplyQuaternions(roll, q[fore]!)
      write(bone, mixed, at[fore]!, home[fore]!, limb.way.fore, longLow)
    })
    q[hand]!.multiplyQuaternions(roll.setFromAxisAngle(lowNow, twist), q[fore]!)
    write(bones.wrist, q[hand]!, at[hand]!, home[hand]!)
    write(bones.hand, q[hand]!, at[hand]!, home[hand]!)
    bendFingers(limb, open)
  }
  /** Overhead a palm looks forward, in a dig up, else at the body. Also: how far the hand is open. */
  const answer: [number, number] = [0, 0]
  function palmOf(limb: Limb, s: number) {
    const wrist = at[limb.hand]!
    const over = smoothstep(wrist.z - at[HEAD]!.z, -0.12, 0.12)
    const joined = (1 - over) * (1 - smoothstep(points[9]!.distanceTo(points[10]!), 0.16, 0.34))
    v.set(s ? -1 : 1, 0.15, 0).multiplyScalar((1 - over) * (1 - joined))
    v.y += over
    v.z += joined
    v.applyQuaternion(chest)
    n.copy(limb.palm).applyQuaternion(q[limb.fore]!)
    n.addScaledVector(lowNow, -n.dot(lowNow)).normalize()
    v.addScaledVector(lowNow, -v.dot(lowNow))
    const sure = smoothstep(v.length(), 0.1, 0.8)
    answer[0] = sure ? calm(angleAbout(lowNow, n, v.normalize()), 85 * DEG) * sure : 0
    answer[1] = Math.max(over, joined * 0.6)
    return answer
  }
  function bendFingers(limb: Limb, open: number) {
    const hand = limb.hand
    for (const finger of limb.fingers) {
      mixed.copy(q[hand]!)
      const thumb = finger === limb.fingers[0]
      for (let j = 0; j < 3; j++) {
        const { at: joint, hinge, bend, id: bone } = finger[j]!
        if (j)
          w.subVectors(joint, finger[j - 1]!.at)
            .applyQuaternion(mixed)
            .add(v)
        else w.subVectors(joint, home[hand]!).applyQuaternion(mixed).add(at[hand]!)
        v.copy(w)
        const wanted = lerp(EASE[j]!, OPEN[j]!, open) * DEG
        if (!thumb) mixed.multiply(roll.setFromAxisAngle(hinge, wanted - bend))
        write(bone, mixed, v, joint)
      }
    }
  }

  function leg(limb: Limb, s: number) {
    const { thigh, shin, foot, ball } = limb
    const bones = ids[s]!
    at[thigh]!.subVectors(home[thigh]!, home[HIPS]!)
      .applyQuaternion(q[HIPS]!)
      .add(at[HIPS]!)
      .lerp(points[11 + s]!, 0.4)
    limbNow.subVectors(points[13 + s]!, at[thigh]!)
    const longUp = clamp(limbNow.length() / limb.size[2], 0.8, 1.22)
    limbNow.normalize()
    at[shin]!.copy(at[thigh]!).addScaledVector(limbNow, longUp * limb.size[2])
    const sole = home[foot]!.z
    w.copy(points[15 + s]!)
    // The engine's ankle and that of the model lie differently high over the floor.
    w.z = Math.max(w.z, sole)
    lowNow.subVectors(w, at[shin]!)
    const longLow = clamp(lowNow.length() / limb.size[3], 0.8, 1.22)
    lowNow.normalize()
    at[foot]!.copy(at[shin]!).addScaledVector(lowNow, longLow * limb.size[3])

    v.copy(limb.way.thigh).normalize().applyQuaternion(q[HIPS]!)
    straight.setFromUnitVectors(v, limbNow).multiply(q[HIPS]!)
    n.copy(right).applyQuaternion(straight)
    const turned = rollOf(limbNow, n, bent.crossVectors(lowNow, limbNow), 60 * DEG)
    n.addScaledVector(limbNow, -n.dot(limbNow)).normalize().applyAxisAngle(limbNow, turned)
    frame(q[thigh]!, limbNow, n).multiply(limb.homeThigh)
    frame(q[shin]!, lowNow, n).multiply(limb.homeShin)
    bones.hip.forEach((bone, k) =>
      write(
        bone,
        mixed.slerpQuaternions(q[HIPS]!, straight, (k + 1) / 3),
        at[thigh]!,
        home[thigh]!,
      ),
    )
    bones.thigh.forEach((bone, k) => {
      roll.setFromAxisAngle(limbNow, -turned * (1 - ROLL[k]!))
      mixed.multiplyQuaternions(roll, q[thigh]!)
      write(bone, mixed, at[thigh]!, home[thigh]!, limb.way.thigh, longUp)
    })
    bones.knee.forEach((bone, k) =>
      write(bone, mixed.slerpQuaternions(q[thigh]!, q[shin]!, (k + 1) / 3), at[shin]!, home[shin]!),
    )
    for (const bone of bones.shin)
      write(bone, q[shin]!, at[shin]!, home[shin]!, limb.way.shin, longLow)
    shoe(limb, at[foot]!.z - sole)
    write(bones.ankle, mixed.slerpQuaternions(q[shin]!, q[foot]!, 0.5), at[foot]!, home[foot]!)
    write(bones.foot, q[foot]!, at[foot]!, home[foot]!)
    write(bones.ball, q[ball]!, at[ball]!, home[ball]!)
  }
  /** On the floor the front of the shoe stays down while the heel comes up; in the air it hangs. */
  function shoe(limb: Limb, lift: number) {
    const { shin, foot, ball, toes } = limb
    const air = smoothstep(lift, 0.13, 0.3)
    v.set(0, 1, 0).applyQuaternion(q[shin]!)
    v.z = 0
    if (v.lengthSq() < 0.04) v.set(0, 1, 0).applyQuaternion(q[HIPS]!).setZ(0)
    side.set(v.y, -v.x, 0)
    frame(limit, w.set(0, 0, 1), side)
    const long = Math.hypot(toes.x, toes.y)
    const heel = Math.asin(clamp(lift / long, 0, 0.72))
    q[foot]!.copy(limit).multiply(roll.setFromAxisAngle(right, -heel))
    mixed.copy(q[shin]!).multiply(roll.setFromAxisAngle(right, -28 * DEG))
    q[foot]!.slerp(mixed, air)
    within(q[foot]!, q[shin]!, 48 * DEG)
    q[ball]!.copy(q[foot]!).slerp(limit, 0.8 * (1 - air))
    within(q[ball]!, q[foot]!, 40 * DEG)
    at[ball]!.copy(toes).applyQuaternion(q[foot]!).add(at[foot]!)
  }

  /** Writes one matrix for each bone; the person stands over the middle of `ground`. */
  return function pose(out: Float32Array, joints: readonly number[][], ground: readonly number[]) {
    target = out
    for (let i = 0; i < 17; i++) {
      const [x, y, z] = joints[i] as [number, number, number]
      points[i]!.set(x - ground[0]!, ground[1]! - y, z)
    }
    body()
    limbs.forEach((limb, s) => {
      arm(limb, s)
      leg(limb, s)
    })
  }
}
