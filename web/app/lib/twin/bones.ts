// Adapted from henry753951/volley-sim2real, web/src/features/lab/court, revision eef23f6.
/** The bones of a player on the page.
 *
 * The first 23 come with the recording. The others follow from them for every picture: the
 * roll of the arms in steps, fifteen finger bones per hand, the waist and half turns at the
 * joints. Everything here is in the frame of the recording: metres, z up, a T-pose that looks
 * along -y with its left arm along +x. */
import * as T from 'three'
import type { Vec, XYZ } from './dress'

export const RECORDED = 23
export const COUNT = 70
export const WAIST = 61

/** The joints of `volley.players` at rest, in millimetres for a player of 1.8 m. */
export const REST: XYZ[] = [
  [0, 0, 0], // hips
  [0, 0, 50],
  [0, 1, 121],
  [0, 9, 197], // chest
  [0, 14, 460],
  [0, -8, 537],
  [0, -28, 598], // head
  [-15, -43, 429], // right clavicle, upper arm, forearm, hand
  [-165, 12, 429],
  [-453, 12, 429],
  [-724, 12, 429],
  [15, -43, 429], // left
  [165, 12, 429],
  [453, 12, 429],
  [724, 12, 429],
  [-100, -26, -84], // right thigh, shin, foot, toes
  [-100, -18, -517],
  [-100, 17, -938],
  [-100, -116, -989],
  [100, -26, -84], // left
  [100, -18, -517],
  [100, 17, -938],
  [100, -116, -989],
]

/** Bones of one side, by the part that they carry. */
export const SIDES = [
  {
    sign: 1,
    clavicle: 11,
    arm: 12,
    fore: 13,
    hand: 14,
    rolls: [27, 28, 29, 30],
    fingers: 31,
    thigh: 19,
    shin: 20,
    foot: 21,
    toe: 22,
    halves: { shoulder: 63, elbow: 65, hip: 67, knee: 69 },
  },
  {
    sign: -1,
    clavicle: 7,
    arm: 8,
    fore: 9,
    hand: 10,
    rolls: [23, 24, 25, 26],
    fingers: 46,
    thigh: 15,
    shin: 16,
    foot: 17,
    toe: 18,
    halves: { shoulder: 62, elbow: 64, hip: 66, knee: 68 },
  },
] as const

/** Near bone, bending bone and the joint it turns about, for the half turns from 62 on. Arms
 * bend without their roll, which 23-30 take. */
const HALVES = [
  [7, 23, 8],
  [11, 27, 12],
  [8, 25, 9],
  [12, 29, 13],
  [0, 15, 15],
  [0, 19, 19],
  [15, 16, 16],
  [19, 20, 20],
] as const
/** Clavicle, upper arm and forearm, in the order of the bones 23-30. */
const ARMS = [
  [7, 8, 9],
  [11, 12, 13],
] as const

/** Hinges and middle lines of the fingers, thumb first, as in `volley/digits.py`. In metres
 * for a player of 1.8 m, on the left hand. */
export const HINGES: XYZ[] = [
  [0.786, 0.807, 0.827],
  [0.822, 0.858, 0.885],
  [0.823, 0.863, 0.89],
  [0.816, 0.855, 0.879],
  [0.804, 0.833, 0.854],
]
export const CENTRES: Vec[] = [
  [-0.035, 0.397],
  [-0.01, 0.425],
  [0.013, 0.43],
  [0.03, 0.425],
  [0.047, 0.414],
]
export const TIPS = [0.843, 0.905, 0.912, 0.899, 0.867]
/** Where these fingers are attached. */
const WRIST = new T.Vector3(...REST[14]!).divideScalar(1000)
const YAW = [-0.31, -0.225, -0.056, 0.105, 0.265]
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

/** The T-pose of one player: standard proportions at his height, with the limbs as long as in
 * a pose of the recording. */
export function skeleton(height: number, at: (bone: number) => XYZ) {
  const size = height / 1.8
  const normal = REST.map(p => new T.Vector3(...p).multiplyScalar(size / 1000))
  const rest = normal.map(p => p.clone())
  const pose = REST.map((_, i) => new T.Vector3(...at(i)))
  /** Length of a bone against the standard one. Both sides count alike. */
  const ratio = (pairs: [number, number][], least = 0.85, most = 1.25) => {
    const all = pairs.map(
      ([a, b]) => pose[a]!.distanceTo(pose[b]!) / normal[a]!.distanceTo(normal[b]!),
    )
    return clamp(all.reduce((s, x) => s + x, 0) / all.length || 1, least, most)
  }
  const hang = (bones: number[], from: number, scale: number) => {
    for (const b of bones)
      rest[b]!.copy(normal[b]!).sub(normal[from]!).multiplyScalar(scale).add(rest[from]!)
  }
  // The trunk and the shoulders give way in many poses, so they stay near the standard.
  hang([1, 2, 3], 0, ratio([[0, 3]], 0.92, 1.04))
  hang([4, 7, 11], 3, ratio([[3, 4]], 0.94, 1.04))
  hang([5, 6], 4, ratio([[4, 6]], 0.94, 1.14))
  const shoulders = [
    [3, 8],
    [3, 12],
  ] as [number, number][]
  hang([8, 12], 3, ratio(shoulders, 0.95, 1.04))
  const pairs = (a: number, b: number) =>
    SIDES.map((_, k): [number, number] => [a + 4 * k, b + 4 * k])
  for (const [a, b] of [
    [8, 9],
    [9, 10],
    [15, 16],
    [16, 17],
    [17, 18],
  ] as const) {
    const scale = ratio(pairs(a, b))
    for (const [near, far] of pairs(a, b)) hang([far], near, scale)
  }
  return { rest, size }
}
export type Skeleton = ReturnType<typeof skeleton>

/** Sets the bones that follow from the recorded ones. Call it after those have moved. */
export function followers(bones: T.Bone[], { rest, size }: Skeleton) {
  const turn = new T.Quaternion()
  const half = new T.Quaternion()
  const spin = new T.Matrix4()
  const step = new T.Matrix4()
  const at = new T.Vector3()
  const flip = new T.Quaternion()
  const axis = { y: new T.Vector3(0, 1, 0), z: new T.Vector3(0, 0, 1) }
  /** Turn everything so far about one hinge of the hand at rest. */
  function hinge(around: T.Vector3, angle: number, x: number, y: number, z: number) {
    step.makeRotationAxis(around, angle)
    at.set(x, y, z).applyMatrix4(step)
    step.setPosition(x - at.x, y - at.y, z - at.z)
    spin.premultiply(step)
  }
  function limbs() {
    let next = RECORDED
    for (const arm of ARMS)
      for (const i of [1, 2] as const) {
        const bone = bones[arm[i]!]!
        turn
          .copy(bones[arm[i - 1]!]!.quaternion)
          .invert()
          .multiply(bone.quaternion)
        let angle = 2 * Math.atan2(turn.x, turn.w)
        if (angle > Math.PI) angle -= 2 * Math.PI
        if (angle < -Math.PI) angle += 2 * Math.PI
        for (const part of [1, 0.5] as const) {
          half.set(Math.sin((-part * angle) / 2), 0, 0, Math.cos((part * angle) / 2))
          bones[next]!.quaternion.copy(bone.quaternion).multiply(half)
          bones[next++]!.position.copy(bone.position)
        }
      }
    const [hips, chest] = [bones[0]!, bones[3]!]
    bones[WAIST]!.quaternion.copy(hips.quaternion).slerp(chest.quaternion, 0.5)
    bones[WAIST]!.position.addVectors(hips.position, chest.position).multiplyScalar(0.5)
    HALVES.forEach(([near, far, joint], k) => {
      const bone = bones[WAIST + 1 + k]!
      bone.quaternion.copy(bones[near]!.quaternion).slerp(bones[far]!.quaternion, 0.5)
      bone.position.copy(bones[joint]!.position)
    })
  }
  /** Bends the fingers by the 19 numbers that a recording holds for each hand, left first. */
  function fingers(hands: number[][]) {
    SIDES.forEach(({ sign, hand: h, fingers: first }, k) => {
      const control = hands[k]!
      const hand = bones[h]!
      const open = clamp(control[18]!, 0, 1)
      for (let d = 0; d < 5; d++)
        for (let last = 0; last < 3; last++) {
          const [cy, cz] = CENTRES[d]!
          const hinges = HINGES[d]!
          spin.identity()
          for (let n = last; n >= 0; n--)
            hinge(axis.y, clamp(control[3 + 3 * d + n]!, -0.25, 1.4), hinges[n]!, 0, cz)
          const yaw = YAW[d]! * open + (d ? 0 : 0.38 * clamp(control[9]!, 0, 1))
          hinge(axis.z, yaw, hinges[0]!, cy, 0)
          const bone = bones[first + 3 * d + last]!
          // How far the wrist itself would move, in the frame of the hand.
          at.copy(WRIST).applyMatrix4(spin).sub(WRIST).multiplyScalar(size)
          turn.setFromRotationMatrix(spin)
          // The right hand is the mirror image of the left one.
          if (sign < 0) {
            turn.set(turn.x, -turn.y, -turn.z, turn.w)
            at.x = -at.x
          }
          bone.position.copy(at).applyQuaternion(hand.quaternion).add(hand.position)
          bone.quaternion.copy(hand.quaternion).multiply(flip.copy(turn))
        }
    })
  }
  /** Where every bone starts in the T-pose. */
  const home = Array.from({ length: COUNT }, () => new T.Vector3())
  rest.forEach((p, i) => home[i]!.copy(p))
  ARMS.forEach((arm, k) =>
    [1, 1, 2, 2].forEach((i, n) => home[RECORDED + 4 * k + n]!.copy(rest[arm[i]!]!)),
  )
  for (const { fingers: first, hand } of SIDES)
    for (let i = 0; i < 15; i++) home[first + i]!.copy(rest[hand]!)
  home[WAIST]!.addVectors(rest[0]!, rest[3]!).multiplyScalar(0.5)
  HALVES.forEach(([, , joint], k) => home[WAIST + 1 + k]!.copy(rest[joint]!))
  return { limbs, fingers, home }
}

/** A point of the standard left hand, seen from its wrist, on a player of this size. */
export const onHand = (size: number, sign: number, x: number, y: number, z: number) =>
  new T.Vector3(x, y, z).sub(WRIST).multiply(new T.Vector3(sign * size, size, size))

/** Wrists and finger tips in metres on the court, for the measurements that are saved. */
export const tips = (bones: T.Bone[], size: number) =>
  SIDES.flatMap(({ hand, sign, fingers }) => [
    bones[hand]!.position.toArray() as XYZ,
    ...TIPS.map((x, d) => {
      const bone = bones[fingers + 3 * d + 2]!
      return onHand(size, sign, x, ...CENTRES[d]!)
        .applyQuaternion(bone.quaternion)
        .add(bone.position)
        .toArray() as XYZ
    }),
  ])
