import { expect, it } from 'vitest'
import { alignedPose, fit, stablePose } from './refine'
import type { MotionPerson, MotionFrame } from '../../utils/motionLayers'

function sample(i: number): MotionFrame {
  const x = 5 + 0.12 * i
  const h = Math.max(0, 0.5 - 0.01 * i * i)
  const xyz = Array.from({ length: 17 }, () => [x, 3, 1 + h])
  xyz[5] = [x, 3, 1.5 + h]
  xyz[7] = [x, 3.05, 1.8 + h]
  xyz[9] = [x, 3, 2.07 + h]
  xyz[15] = xyz[16] = [x, 3, h - 0.1]
  const p: MotionPerson = {
    id: 0,
    sourceId: 7,
    box: [0, 0, 200, 200],
    ground: [x, 3, 0],
    xyz,
    uv: xyz.map((_, j) => (j === 9 ? [100, 80] : [30, 100])),
    action: '',
    detail: '',
    skill: '',
    body: '',
    prob: 1,
    height: h,
    foot: null,
    airborne: h > 0,
  }
  return { people: [p], group: null, phase: null, ball: [5, 4, 2.75] }
}
it('preserves motion at both ends, rejects a bad sample and does not cross a track switch', () => {
  expect(
    fit(
      Array.from({ length: 7 }, (_, t) => ({ t, v: 3 + t * 0.2 })),
      0.3,
    ),
  ).toBeCloseTo(3)
  expect(
    fit(
      [-2, -1, 0, 1, 2].map(t => ({ t, v: t === 0 ? 8 : 2 })),
      0.2,
    ),
  ).toBeCloseTo(2, 2)
  const frames = Array.from({ length: 17 }, (_, i) => sample(i - 8))
  frames[10]!.people[0]!.id = 1
  frames[10]!.people[0]!.ground = [10, 3, 0]
  const poses = frames.map((f, i) => stablePose(frames, i, f.people[0]!))
  expect(poses[9]!.ground![0]).toBeCloseTo(5.12)
  expect(poses[0]!.xyz![15]![2]).toBeGreaterThanOrEqual(0.078)
  const apex = poses.map(p => p.xyz![11]![2]!)
  expect(apex.indexOf(Math.max(...apex))).toBe(8)
})
it('uses a bounded arm reach only for a matching wrist and never changes recorded measurements', () => {
  const frames = [sample(0)]
  const p = frames[0]!.people[0]!
  const before = structuredClone(frames)
  const hit = { frame: 0, trackId: 0, group: 'attack', ball: { x: 0.5, y: 0.4 } }
  const aligned = alignedPose(frames, 0, p, hit, 200, 200)
  expect(Math.hypot(...aligned.xyz![9]!.map((v, i) => v - frames[0]!.ball![i]!))).toBeCloseTo(
    0.22,
    2,
  )
  for (const other of [
    { ...hit, trackId: 3 },
    { ...hit, group: 'receive' },
    { ...hit, ball: { x: 1, y: 0.8 } },
  ]) {
    expect(alignedPose(frames, 0, p, other, 200, 200)).toBe(stablePose(frames, 0, p))
  }
  expect(frames).toEqual(before)
})
