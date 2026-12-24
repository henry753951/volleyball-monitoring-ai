import { describe, expect, it } from 'vitest'
import {
  COURT_CAMERAS,
  courtSpot,
  HALF_LENGTH,
  HALF_WIDTH,
  mixCameras,
  projector,
} from './courtCamera'

describe('court camera', () => {
  const { intro, player } = COURT_CAMERAS

  it('puts the middle of the court where the camera says', () => {
    expect(projector(player)({ x: 0, y: 0 })).toMatchObject({
      x: player.screenX,
      y: player.screenY,
    })
  })

  it('keeps home left, the far side up and the air above the floor', () => {
    const project = projector({ ...intro, turn: 0 })
    const middle = project({ x: 0, y: 0 })!
    expect(project({ x: -HALF_LENGTH, y: 0 })!.x).toBeLessThan(middle.x)
    expect(project({ x: 0, y: HALF_WIDTH })!.y).toBeLessThan(middle.y)
    expect(project({ x: 0, y: HALF_WIDTH })!.scale).toBeLessThan(middle.scale)
    expect(project({ x: 0, y: 0, z: 2.4 })!.y).toBeLessThan(middle.y)
  })

  it('draws nothing behind the camera', () => {
    expect(projector(intro)({ x: 0, y: -60 })).toBeNull()
  })

  it.each(['intro', 'player'] as const)('shows the whole court in the %s view', view => {
    const project = projector(COURT_CAMERAS[view])
    for (const x of [-HALF_LENGTH, HALF_LENGTH])
      for (const y of [-HALF_WIDTH, HALF_WIDTH]) {
        const corner = project({ x, y })!
        expect(corner.x).toBeGreaterThan(0)
        expect(corner.x).toBeLessThan(1920)
        expect(corner.y).toBeLessThan(1080)
      }
  })

  it('moves between two views and reads analysis positions', () => {
    expect(mixCameras(intro, player, 0)).toEqual(intro)
    expect(mixCameras(intro, player, 1).distance).toBeCloseTo(player.distance)
    expect(courtSpot({ x: 0, y: 0 })).toEqual({ x: -HALF_LENGTH, y: HALF_WIDTH })
  })
})
