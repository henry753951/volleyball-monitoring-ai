import * as T from 'three'
import { describe, expect, it } from 'vitest'
import type { Point } from './album'
import { createStance } from './stance'

const mirror = ([x, y, z]: Point): Point => [-x, y, z]
/** A person at rest who looks along +y with the arms half lowered; left is -x. */
const arm: Point[] = [
  [-0.01, 0, 1.66],
  [-0.19, 0, 1.64],
  [-0.38, 0, 1.38],
  [-0.52, 0.17, 1.22],
]
const leg: Point[] = [
  [-0.1, 0, 1.13],
  [-0.12, 0, 0.6],
  [-0.14, 0, 0.12],
  [-0.16, 0.15, 0.03],
]
const rest: Point[] = [
  [0, 0, 1.15],
  [0, 0, 1.18],
  [0, 0, 1.31],
  [0, 0, 1.55],
  [0, 0, 1.72],
  [0, 0, 1.85],
  ...arm,
  ...arm.map(mirror),
  ...leg,
  ...leg.map(mirror),
]
const finger = (x: number, y: number): Point[] =>
  [0, 1, 2, 3].map(j => [x - 0.01 * j, y + 0.02 * j, 1.16 - 0.03 * j - 0.002 * j * j])
const hand = [finger(-0.53, 0.2), ...[0.25, 0.23, 0.21, 0.19].map(y => finger(-0.57, y))]
const sides = ['l', 'r'].flatMap(s =>
  [
    'clavicle shA shB U0 U1 U2 elA elB L0 L1 L2 wr hand hipA hipB T0 T1 T2 knA knB C0 C1 C2 an foot ball',
    [1, 2, 3, 4, 5].flatMap(f => [1, 2, 3].map(j => `f${f}${j}`)).join(' '),
  ]
    .join(' ')
    .split(' ')
    .map(name => `${name}_${s}`),
)
const names = [
  ...['pelvis', 'spine_01', 'spine_03', 'spine_05', 'neck_01', 'head', 'hair1', 'hair2', 'hair3'],
  ...sides,
]
const pose = createStance(rest, [hand, hand.map(f => f.map(mirror))], names)

/** Joints as the engine gives them, for somebody who looks along +x of the court. */
type Joint = [forward: number, right: number, up: number]
const court = (joints: Joint[]) => joints.map(([f, r, z]) => [f, r, z])
const both = (f: number, r: number, z: number): Joint[] => [
  [f, -r, z],
  [f, r, z],
]
const standing = [
  [0.1, 0, 1.75] as Joint,
  ...both(0.09, 0.03, 1.78),
  ...both(0, 0.07, 1.75),
  ...both(0, 0.19, 1.55),
  ...both(0, 0.24, 1.25),
  ...both(0.08, 0.26, 0.98),
  ...both(0, 0.1, 1),
  ...both(0.02, 0.12, 0.54),
  ...both(0, 0.14, 0.1),
]
const matrices = new Float32Array(names.length * 16)
const at = (name: string, point: Point) =>
  new T.Vector3(...point).applyMatrix4(
    new T.Matrix4().fromArray(matrices, 16 * names.indexOf(name)),
  )
const place = (joints: Joint[]) => pose(matrices, court(joints), [0, 0, 0])

describe('the stance of a person', () => {
  it('puts hands, knees and head where they were measured, looking the same way', () => {
    place(standing)
    expect([...matrices].every(Number.isFinite)).toBe(true)
    // The court runs the other way across than the axes of the model.
    const wrist = at('hand_r', rest[13]!)
    expect(wrist.x).toBeCloseTo(0.08, 1)
    expect(wrist.y).toBeCloseTo(-0.26, 1)
    expect(wrist.z).toBeCloseTo(0.98, 1)
    expect(at('C0_l', rest[15]!).z).toBeCloseTo(0.54, 1)
    const nose = at('head', [0, 0.1, 1.88])
    expect(nose.x).toBeGreaterThan(at('head', rest[5]!).x + 0.05)
  })
  it('keeps soles on the floor and never below it', () => {
    place(standing)
    for (const side of ['l', 'r'] as const) {
      const foot = rest[side === 'l' ? 16 : 20]!
      expect(at('foot_' + side, [foot[0], foot[1], 0]).z).toBeCloseTo(0, 1)
      expect(at('foot_' + side, [foot[0], foot[1], 0]).z).toBeGreaterThan(-0.01)
    }
  })
  it('joins the parts of an arm at the elbow in every position', () => {
    for (let turn = 0; turn < 24; turn++) {
      const angle = (turn / 24) * 2 * Math.PI
      const raised = standing.map(joint => [...joint] as Joint)
      raised[8] = [0.28 * Math.sin(angle), 0.24, 1.55 + 0.28 * Math.cos(angle)]
      raised[10] = [0.5 * Math.sin(angle + 0.4), 0.26, 1.55 + 0.5 * Math.cos(angle + 0.4)]
      place(raised)
      const elbow = rest[12]!
      const upper = at('U2_r', elbow)
      for (const name of ['elA_r', 'elB_r', 'L0_r'])
        expect(at(name, elbow).distanceTo(upper)).toBeLessThan(0.02)
    }
  })
  it('turns nothing by a jump when an arm goes slowly round', () => {
    let before: T.Quaternion | null = null
    for (let step = 0; step <= 180; step++) {
      const angle = (step / 180) * Math.PI
      const raised = standing.map(joint => [...joint] as Joint)
      raised[8] = [0.28 * Math.sin(angle), 0.24, 1.55 - 0.28 * Math.cos(angle)]
      raised[10] = [0.5 * Math.sin(angle + 0.5), 0.26, 1.55 - 0.5 * Math.cos(angle + 0.5)]
      place(raised)
      const now = new T.Quaternion().setFromRotationMatrix(
        new T.Matrix4().fromArray(matrices, 16 * names.indexOf('hand_r')),
      )
      if (before) expect(now.angleTo(before)).toBeLessThan(0.35)
      before = now
    }
  })
})
