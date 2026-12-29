import { describe, expect, it } from 'vitest'
import type { MotionMedia, MotionPerson } from '~/utils/replay/motionLayers'
import { projector } from '../court/courtCamera'
import { directedCamera } from './direction'

const FPS = 60
const [W, H] = [1920, 1080]
const PLACES: Record<number, [number, number]> = {
  1: [-0.8, 2],
  2: [14, 6],
  3: [10.5, 4],
  4: [11, 1.5],
  5: [3, 6],
}
/** Serve, receive, set, attack, and the ball comes down in the left half. */
const TOUCHES = [
  { frame: 60, trackId: 1, group: 'serve' },
  { frame: 120, trackId: 2, group: 'receive' },
  { frame: 190, trackId: 3, group: 'set' },
  { frame: 250, trackId: 4, group: 'attack' },
]
const COUNT = 420
const STOPS = [
  { frame: 0, at: [-0.8, 2, 1.2] },
  { frame: 60, at: [-0.5, 2, 2.6] },
  { frame: 120, at: [13.7, 6, 0.8] },
  { frame: 190, at: [10.4, 4, 2.4] },
  { frame: 250, at: [10.7, 1.5, 2.9] },
  { frame: 280, at: [2, 6, 0.1] },
]
function ballAt(i: number) {
  const next = STOPS.findIndex(stop => stop.frame > i)
  if (next < 0) return STOPS.at(-1)!.at
  const [a, b] = [STOPS[next - 1]!, STOPS[next]!]
  const t = (i - a.frame) / (b.frame - a.frame)
  const lift = a.frame === 250 ? 0 : 4 * ((b.frame - a.frame) / FPS) ** 2 * 1.23 * t * (1 - t)
  return a.at.map((v, k) => v + (b.at[k]! - v) * t + (k === 2 ? lift : 0))
}
const person = (id: number) =>
  ({ id, sourceId: id, ground: [...PLACES[id]!, 0] }) as unknown as MotionPerson
const rally = (ball = ballAt as (i: number) => number[] | null): MotionMedia => ({
  version: 1,
  runId: 'r',
  sha256: '',
  width: W,
  height: H,
  frames: Array.from({ length: COUNT }, (_, i) => ({
    people: Object.keys(PLACES).map(id => person(Number(id))),
    ball: ball(i),
    phase: null,
    group: null,
  })),
})
const view = (media: MotionMedia, at: number, zoom = false) =>
  directedCamera(media, at, TOUCHES, W, H, zoom, FPS)!
const inside = (spot: { x: number; y: number } | null) =>
  !!spot && spot.x > 0 && spot.x < W && spot.y > 0 && spot.y < H

describe('the camera that directs itself', () => {
  it('never loses the ball, nor the player at it', () => {
    for (const zoom of [false, true]) {
      const media = rally()
      for (let i = 0; i <= 280; i += 1) {
        const project = projector(view(media, i, zoom))
        const [x, y, z] = ballAt(i) as [number, number, number]
        expect(inside(project({ x: x - 9, y: 4.5 - y, z })), `ball at ${i}`).toBe(true)
      }
      for (const { frame, trackId } of TOUCHES) {
        const project = projector(view(media, frame, zoom))
        const [x, y] = PLACES[trackId]!
        for (const z of [0, 2.5]) expect(inside(project({ x: x - 9, y: 4.5 - y, z }))).toBe(true)
      }
    }
  })

  it('stands behind the server and behind the attacker, and ends close to who scored', () => {
    const media = rally()
    // The server plays from the left end, the attacker from the right half.
    expect(view(media, 50).turn).toBeLessThan(-35)
    expect(view(media, 250).turn).toBeGreaterThan(20)
    const end = view(media, COUNT - 1)
    expect(end.distance).toBeLessThan(view(media, 100).distance)
    const [x, y] = PLACES[4]!
    const star = projector(end)({ x: x - 9, y: 4.5 - y, z: 1.1 })!
    expect(Math.abs(star.x - W / 2)).toBeLessThan(W * 0.12)
  })

  it('moves without a jerk and shows the same picture after a jump', () => {
    const media = rally()
    let before = view(media, 0)
    for (let i = 1; i < COUNT; i += 1) {
      const now = view(media, i)
      expect(Math.abs(now.turn - before.turn) * FPS).toBeLessThan(90)
      expect(Math.abs(now.distance - before.distance) * FPS).toBeLessThan(20)
      expect(Math.abs(now.turn)).toBeLessThan(90)
      before = now
    }
    const other = rally()
    expect(view(other, 300)).toEqual(view(media, 300))
    expect(view(other, 90.5)).toEqual(view(media, 90.5))
  })

  it('goes from player to player when the ball was not found', () => {
    const media = rally(() => null)
    expect(view(media, 60).look!.x).toBeLessThan(-3)
    expect(view(media, 120).look!.x).toBeGreaterThan(1)
    expect(
      directedCamera({ ...media, frames: rally(() => null).frames }, 0, [], W, H, false, FPS),
    ).toBeNull()
  })
})
