import { expect, it } from 'vitest'
import type { MotionMedia, MotionPerson } from '../../utils/motionLayers'
import { projector } from '../courtCamera'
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
const hits = [
  { frame: 10, trackId: 1 },
  { frame: 50, trackId: 2 },
]
function view(media: MotionMedia, time: number, zoom = false) {
  return broadcastCamera(media, time, hits, 1920, 1080, 0, true, zoom)
}
const flight = (i: number) => [2 + 14 * Math.max(0, Math.min(1, (i - 10) / 40)), 4, 2]
it('keeps a locked view when requested and fits the whole floor without data', () => {
  for (const [w, h, turn] of [
    [1920, 1080, 0],
    [920, 700, 34],
    [960, 540, -90],
  ] as const) {
    const fixed = (media: MotionMedia, at: number, auto = false) =>
      broadcastCamera(media, at, hits, w, h, turn, auto, false)
    const camera = fixed(rally(flight), 0)
    expect(fixed(rally(flight), 43)).toEqual(camera)
    expect(
      fixed(
        rally(() => null),
        22,
        true,
      ),
    ).toEqual(camera)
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
  }
})
it('pans through the pass, leads the receiver and gives the same shot after a seek', () => {
  const media = rally(flight)
  const start = view(media, 10),
    middle = view(media, 30),
    end = view(media, 50)
  // Anticipate the pass but retain the hitter within the central half.
  const hitter = projector(start)({ x: -7, y: 0.5, z: 2 })!
  expect(hitter.x).toBeGreaterThan(1920 * 0.25)
  expect(hitter.x).toBeLessThan(1920 * 0.5)
  expect(middle.look!.x).toBeGreaterThan(0)
  expect(middle.look!.x).toBeLessThan(1)
  expect(end.look!.x).toBeGreaterThan(3)
  expect(view(media, 30)).toEqual(middle)
  expect(view(media, 30, true).distance).toBeLessThan(middle.distance)
  let previous = start
  for (let i = 1; i <= 160; i++) {
    const now = view(media, 10 + i / 4)
    const delta = now.look!.x - previous.look!.x
    expect(delta).toBeGreaterThan(0)
    expect(delta).toBeLessThan(0.075)
    expect(now.turn).toBeLessThan(previous.turn)
    previous = now
  }
})

it('can travel between two contacts without a ball or an uninterrupted player track', () => {
  const media = rally(() => null)
  function person(id: number, x: number): MotionPerson {
    return {
      id,
      sourceId: id,
      ground: [x, 4.5, 0],
      box: [],
      uv: [],
      foot: null,
      xyz: null,
      prob: 1,
      airborne: false,
      action: '',
      body: '',
      detail: '',
      skill: '',
      height: 0,
    }
  }
  media.frames[10]!.people = [person(1, 2)]
  media.frames[50]!.people = [person(2, 16)]
  for (let i = 18; i <= 39; i++) media.frames[i]!.people = [person((i % 2) + 1, i % 2 ? 18 : 0)]
  const first = projector(view(media, 10))({ x: -7, y: 0, z: 2 })!
  expect(first.x).toBeGreaterThan(1920 * 0.25)
  expect(first.x).toBeLessThan(1920 * 0.5)
  expect(view(media, 50).look!.x).toBeGreaterThan(3)
  expect(view(media, 30).look!.x).toBeGreaterThan(0)
  expect(view(media, 30).look!.x).toBeLessThan(1)
  expect(broadcastCamera(media, 30, [], 1920, 1080, 0, true, false).look).toBeUndefined()
})
it('rejects a single bad detection, spans a dropout and gently opens the frame for a lob', () => {
  const media = rally(i =>
    i === 22
      ? [20, 13, 12]
      : i > 23 && i < 28
        ? null
        : [...flight(i).slice(0, 2), 2 + 7 * Math.sin((Math.PI * i) / 60)],
  )
  const start = view(media, 0, true)
  let previous = start
  for (let i = 1; i < 61; i++) {
    const now = view(media, i, true)
    expect(Math.abs(now.distance - previous.distance)).toBeLessThan(0.4)
    expect(Math.abs(now.look!.x - previous.look!.x)).toBeLessThan(0.4)
    const spot = media.frames[i]!.ball
    if (spot && i !== 22) {
      const p = projector(now)({ x: spot[0]! - 9, y: 4.5 - spot[1]!, z: spot[2]! })!
      expect(p.x).toBeGreaterThan(0)
      expect(p.x).toBeLessThan(1920)
      expect(p.y).toBeGreaterThan(0)
      expect(p.y).toBeLessThan(1080)
    }
    previous = now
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

it('limits the effect of a high pass to its neighbourhood and makes fixed zoom useful', () => {
  const media = rally(() => [9, 4.5, 2])
  media.frames = Array.from({ length: 241 }, (_, i) => ({
    ...media.frames[0]!,
    ball: [9, 4.5, Math.max(2, 10 - 0.009 * (i - 120) ** 2)],
  }))
  const normal = view(media, 0, true)
  const high = view(media, 120, true)
  expect(high.distance).toBeGreaterThan(normal.distance + 4)
  expect(view(media, 240, true).distance).toBeCloseTo(normal.distance)
  expect(view(media, 20, true).distance).toBeCloseTo(normal.distance)
  expect(projector(high)({ x: 0, y: 0, z: 10 })!.y).toBeGreaterThan(30)
  const fixed = (frame: number, zoom: boolean) =>
    broadcastCamera(media, frame, hits, 1920, 1080, 0, false, zoom)
  expect(fixed(0, true)).toEqual(fixed(120, true))
  const scale = (zoom: boolean) => projector(fixed(120, zoom))({ x: 0, y: 0 })!.scale
  expect(scale(true) / scale(false)).toBeCloseTo(1.28)
})

it('stays with a measured crossing even when a pair of distant contacts suggests the other side', () => {
  const media = rally(i => [
    i < 15 || i > 45 ? 15 : 15 - 12 * Math.sin(((i - 15) * Math.PI) / 30),
    4.5,
    2,
  ])
  const camera = view(media, 30, true)
  expect(camera.look!.x).toBeLessThan(0)
  const at = projector(camera)({ x: -6, y: 0, z: 2 })!
  expect(at.x).toBeGreaterThan(0)
})
