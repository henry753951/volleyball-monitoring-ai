import { expect, it } from 'vitest'
import type { MotionMedia } from '~/utils/replay/motionLayers'
import { projector } from '../court/courtCamera'
import { broadcastBall, broadcastCamera } from './director'

function rally(ball: (i: number) => number[] | null): MotionMedia {
  return {
    version: 1,
    runId: 'test',
    sha256: '',
    width: 1920,
    height: 1080,
    frames: Array.from({ length: 61 }, (_, i) => ({
      people: [],
      ball: ball(i),
      phase: null,
      group: null,
    })),
  }
}
it('fits the whole floor from every angle and comes closer on request', () => {
  for (const [w, h, turn] of [
    [1920, 1080, 0],
    [920, 700, 34],
    [960, 540, -90],
  ] as const) {
    const camera = broadcastCamera(w, h, turn, false)
    expect(camera.turn).toBe(turn)
    const project = projector(camera)
    for (const x of [-9, 9])
      for (const y of [-4.5, 4.5]) {
        const p = project({ x, y })!
        expect(p.x).toBeGreaterThan(0)
        expect(p.x).toBeLessThan(w)
        expect(p.y).toBeGreaterThan(0)
        expect(p.y).toBeLessThan(h)
      }
    const scale = (zoom: boolean) =>
      projector(broadcastCamera(w, h, turn, zoom))({ x: 0, y: 0 })!.scale
    expect(scale(true) / scale(false)).toBeCloseTo(1.28)
  }
})

it('repairs only short excursions, interpolates fractional samples and never alters Mono observations', () => {
  const media = rally(i => {
    if (i === 10 || i === 11) return [16, 7, 2]
    if (i >= 21 && i < 36 && i % 2 !== 0) return [5, 20, 2]
    if (i >= 41 && i <= 43) return [15, 9, 3]
    if (i === 46) return null
    return [5 + i * 0.02, 4 + i * 0.08, 2]
  })
  const original = structuredClone(media)
  for (const i of [10, 11, 21, 23, 25, 27, 29, 31, 33, 35, 35.75]) {
    const q = broadcastBall(media, i)!
    expect(q[0]).toBeCloseTo(5 + i * 0.02)
    expect(q[1]).toBeCloseTo(4 + i * 0.08)
  }
  expect(broadcastBall(media, 42)).toEqual([15, 9, 3])
  expect(broadcastBall(media, 45.7)).toEqual(media.frames[45]!.ball)
  expect(broadcastBall(media, 46.5)).toBeNull()
  expect(media).toEqual(original)
})

it('carries a hard ball from picture to picture at any rate of the film', () => {
  // 40 metres a second.
  const at25 = rally(i => [i * 1.6, 4, 3])
  expect(broadcastBall(at25, 5.5, 25)![0]).toBeCloseTo(8.8)
  // The same way in one picture of a fast film is another ball.
  expect(broadcastBall(at25, 5.5, 60)![0]).toBeCloseTo(8)
})
