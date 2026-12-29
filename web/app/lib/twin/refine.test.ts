import { expect, it } from 'vitest'
import { alignedPose, bridgeCourtPose, fit, samplePose, stablePose } from './refine'
import type { MotionPerson, MotionFrame } from '~/utils/replay/motionLayers'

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
    { ...hit, ball: { x: 3, y: 2.4 } },
  ]) {
    expect(alignedPose(frames, 0, p, other, 200, 200)).toBe(stablePose(frames, 0, p))
  }
  expect(frames).toEqual(before)
})

it('interpolates world joints and ground at the same subframe without modifying either sample', () => {
  const frames = [sample(0), sample(1)]
  const before = structuredClone(frames)
  const a = frames[0]!.people[0]!,
    b = frames[1]!.people[0]!
  const start = stablePose(frames, 0, a),
    end = stablePose(frames, 1, b)
  const pose = samplePose(frames, 0, a, 0.25)
  expect(pose.ground![0]).toBeCloseTo(0.75 * start.ground![0]! + 0.25 * end.ground![0]!)
  expect(pose.xyz![9]![2]).toBeCloseTo(0.75 * start.xyz![9]![2]! + 0.25 * end.xyz![9]![2]!)
  const early = samplePose(frames, 1, b, 0.25)
  expect(early.ground![0]).toBeCloseTo(pose.ground![0]!)
  expect(early.xyz![9]![2]).toBeCloseTo(pose.xyz![9]![2]!)
  expect(samplePose(frames, 0, a, 1)).toBe(end)
  expect(samplePose(frames, 0, a, 0)).toBe(start)
  expect(frames).toEqual(before)
})

it('never interpolates across missing observations, changed IDs or teleports', () => {
  for (const mutate of [
    (p: MotionPerson) => {
      p.id = 4
    },
    (p: MotionPerson) => {
      p.id = null
    },
    (p: MotionPerson) => {
      p.sourceId = 8
    },
    (p: MotionPerson) => {
      p.ground = null
    },
    (p: MotionPerson) => {
      p.xyz = null
    },
    (p: MotionPerson) => {
      p.ground![0] = 15
    },
    (p: MotionPerson) => {
      p.xyz![9]![0] = 15
    },
  ]) {
    const frames = [sample(0), sample(1)]
    const p = frames[0]!.people[0]!
    mutate(frames[1]!.people[0]!)
    expect(samplePose(frames, 0, p, 0.5)).toBe(stablePose(frames, 0, p))
  }
})

it('reuses the contact pose during an orbit until calibration or identity changes', () => {
  const frames = [sample(0)]
  const p = frames[0]!.people[0]!
  const hit = { frame: 0, trackId: 0, group: 'attack', ball: { x: 0.5, y: 0.4 } }
  const contact = alignedPose(frames, 0, p, hit, 200, 200)
  expect(samplePose(frames, 0, p, 0, { ...hit }, 200, 200)).toBe(contact)
  expect(samplePose(frames, 0, p, 0, hit, 1920, 1080)).not.toBe(contact)
})

it('bridges only brief whole-court depth gaps with unbroken 2D identities', () => {
  const frames = Array.from({ length: 5 }, (_, i) => sample(i))
  for (const row of frames.slice(1, 4)) {
    row.people[0]!.ground = null
    row.people[0]!.xyz = null
  }
  const p = frames[2]!.people[0]!
  const bridge = () => bridgeCourtPose(frames, 2, p, 2.5)
  expect(bridge()?.ground?.[0]).toBeCloseTo(5.3)
  expect(p.ground).toBeNull()
  frames[1]!.people[0]!.sourceId = 40
  expect(bridge()).toBeNull()
  frames[1]!.people[0]!.sourceId = 7
  frames[4]!.people[0]!.ground = [15, 3, 0]
  expect(bridge()).toBeNull()
  frames.splice(4, 1, structuredClone(frames[3]!), sample(5))
  expect(bridge()).toBeNull()
  frames[1]!.people = []
  expect(bridge()).toBeNull()
})

it('interpolates a common depth error at a block only when the torso and corrected track agree', () => {
  const frames = Array.from({ length: 15 }, (_, i) => sample(i - 7))
  const p = frames[7]!.people[0]!
  const q = frames[8]!.people[0]!
  q.ground![1]! += 0.87
  q.xyz!.forEach(j => (j[1]! += 0.87))
  const hit = { frame: 8, group: 'block', trackId: 0 }
  const start = samplePose(frames, 7, p, 7, hit)
  const end = samplePose(frames, 8, q, 8, hit)
  const mid = samplePose(frames, 7, p, 7.5, hit)
  expect(mid.ground![0]).toBeCloseTo((start.ground![0]! + end.ground![0]!) / 2)
  expect(samplePose(frames, 8, q, 7.5, hit).ground![0]).toBeCloseTo(mid.ground![0]!)
  expect(samplePose(frames, 7, p, 7.5)).toBe(start)
  q.uv[5]![0]! += 80
  expect(samplePose(frames, 7, p, 7.5, hit)).toBe(start)
})

it('leaves a pose alone that the engine steadied over the whole track', () => {
  const person = (shift: number) =>
    ({
      id: 1,
      sourceId: 1,
      steady: true,
      box: [0, 0, 10, 20],
      uv: [],
      foot: null,
      ground: [4 + shift, 3, 0],
      height: 0,
      xyz: Array.from({ length: 17 }, () => [4 + shift, 3, 1]),
    }) as never
  const frames = [0, 0.5, 0].map(shift => ({ people: [person(shift)] })) as never as Parameters<
    typeof stablePose
  >[0]
  const pose = stablePose(frames, 1, frames[1]!.people[0]!)
  expect(pose.ground).toEqual([4.5, 3, 0])
  expect(pose.xyz![0]).toEqual([4.5, 3, 1])
})
