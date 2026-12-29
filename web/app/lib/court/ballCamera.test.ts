import { describe, expect, it } from 'vitest'
import type { BallRoute } from '~/utils/stage/stageBallRoute'
import { fitDistance, followCamera, orbitCamera, ORBITS, turnOrbit, zoomOrbit } from './ballCamera'
import { HALF_LENGTH, HALF_WIDTH, projector } from './courtCamera'

describe('looking at the court', () => {
  it.each([
    [300, 420, 'back'],
    [900, 500, 'side'],
  ] as const)('fits the whole court into %i x %i', (width, height, name) => {
    const project = projector(
      orbitCamera(ORBITS[name], width, height, fitDistance(ORBITS[name], width, height)),
    )
    for (const x of [-HALF_LENGTH, HALF_LENGTH])
      for (const y of [-HALF_WIDTH, HALF_WIDTH]) {
        const spot = project({ x, y })!
        expect(spot.x).toBeGreaterThan(0)
        expect(spot.x).toBeLessThan(width)
        expect(spot.y).toBeGreaterThan(0)
        expect(spot.y).toBeLessThan(height)
      }
  })
  it('turns all the way round but never under the floor', () => {
    let orbit = ORBITS.side
    for (let step = 0; step < 50; step += 1) orbit = turnOrbit(orbit, 40, -40)
    expect(Math.abs(orbit.turn)).toBeLessThanOrEqual(180)
    expect(orbit.height).toBe(4)
    expect(zoomOrbit(orbit, 100).zoom).toBe(3.5)
  })
  it('goes with the ball without a jump and closes in where it lands', () => {
    const stops = [-8, 6, -5, 7].map((x, at) => ({ x, y: 0, z: 2, at }))
    const landing = { x: 7, y: 1, z: 0, at: 4 }
    const route: BallRoute = { kind: 'space', stops, track: [...stops, landing], landing }
    const base = orbitCamera(ORBITS.side, 560, 330, 60)
    let before = followCamera(route, -2, base)
    expect(base.turn).toBe(0)
    for (let at = -2; at < 8; at += 1 / 30) {
      const now = followCamera(route, at, base)
      expect(now.turn).toBe(0)
      before = now
    }
    expect(before.distance).toBeLessThan(base.distance)
    expect(before.look!.x).toBeGreaterThan(2)
  })
  it('walks to the side of the ball only when asked, and never jumps', () => {
    const track = [-8, 6, -5, 7].map((x, at) => ({ x, y: 0, z: 2, at }))
    const route: BallRoute = { kind: 'space', stops: track, track, landing: null }
    const base = orbitCamera(ORBITS.side, 560, 330, 60)
    let before = followCamera(route, -2, base, true).turn
    let widest = 0
    for (let at = -2; at < 6; at += 1 / 60) {
      const now = followCamera(route, at, base, true)
      expect(followCamera(route, at, base).turn).toBe(base.turn)
      expect(Math.abs(now.turn - before)).toBeLessThan(1)
      widest = Math.max(widest, Math.abs(now.turn - base.turn))
      before = now.turn
    }
    expect(widest).toBeGreaterThan(4)
    expect(widest).toBeLessThanOrEqual(26)
  })
})
