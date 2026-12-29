import { expect, it } from 'vitest'
import type { MotionMedia, MotionPerson } from '~/utils/replay/motionLayers'
import { poseAcross, poseKept } from './across'

function person(x: number): MotionPerson {
  return {
    id: 5,
    sourceId: 1,
    box: [100 * x, 100, 100 * x + 80, 300],
    uv: [],
    xyz: Array.from({ length: 17 }, (_, i) => [x, 3, 0.2 + i / 10]),
    foot: null,
    ground: [x, 3, 0],
    height: 0,
    airborne: false,
    action: '',
    body: '',
    detail: '',
    skill: '',
    prob: 1,
  }
}
const media = (missing: (i: number) => boolean) =>
  ({
    width: 1920,
    height: 1080,
    frames: Array.from({ length: 60 }, (_, i) => ({
      people: missing(i) ? [] : [person(5 + i * 0.02)],
      ball: null,
      phase: null,
      group: null,
    })),
  }) as unknown as MotionMedia

it('crosses a hole of a tenth of a second in a straight line, forwards and backwards alike', () => {
  const holed = media(i => i >= 20 && i < 26)
  let before = poseAcross(holed, 17, 5, undefined)!.ground![0]!
  for (let at = 17.25; at <= 28; at += 0.25) {
    const x = poseAcross(holed, at, 5, undefined)!.ground![0]!
    expect(x - before).toBeGreaterThan(0)
    expect(x - before).toBeLessThan(0.012)
    before = x
  }
})

it('keeps the last pose for a moment and invents nobody after that', () => {
  const lost = media(i => i >= 20)
  expect(poseAcross(lost, 23, 5, undefined)!.ground![0]).toBeCloseTo(5.38)
  expect(poseAcross(lost, 40, 5, undefined)).toBeNull()
  expect(poseAcross(lost, 10, 7, undefined)).toBeNull()
})

it('leaves a player who is lost for good where they were seen last', () => {
  const lost = media(i => i >= 40)
  const hit = { frame: 10, trackId: 5, group: 'attack' }
  const at = (frame: number) => poseKept(lost, frame, 5, hit)!.ground![0]!
  expect(at(55)).toBeCloseTo(at(39), 2)
  expect(Math.abs(at(55) - at(10))).toBeGreaterThan(0.4)
  expect(poseKept(lost, 55, 7, hit)).toBeNull()
})
