import { describe, expect, it } from 'vitest'
import {
  courtSpot,
  HALF_LENGTH,
  HALF_WIDTH,
  mixCameras,
  PLAYER_CAMERA,
  PLAYER_CAMERA_FROM,
  projector,
} from './courtCamera'

describe('court camera', () => {
  const [from, player] = [PLAYER_CAMERA_FROM, PLAYER_CAMERA]

  it('puts the middle of the court where the camera says', () => {
    expect(projector(player)({ x: 0, y: 0 })).toMatchObject({
      x: player.screenX,
      y: player.screenY,
    })
  })

  it('keeps home left, the far side up and the air above the floor', () => {
    const project = projector({ ...player, turn: 0 })
    const middle = project({ x: 0, y: 0 })!
    expect(project({ x: -HALF_LENGTH, y: 0 })!.x).toBeLessThan(middle.x)
    expect(project({ x: 0, y: HALF_WIDTH })!.y).toBeLessThan(middle.y)
    expect(project({ x: 0, y: HALF_WIDTH })!.scale).toBeLessThan(middle.scale)
    expect(project({ x: 0, y: 0, z: 2.4 })!.y).toBeLessThan(middle.y)
  })

  it('puts another place in the middle when it looks there', () => {
    const look = { x: 5, y: -2 }
    expect(projector({ ...player, look })(look)).toMatchObject({
      x: player.screenX,
      y: player.screenY,
    })
  })

  it('draws nothing behind the camera', () => {
    expect(projector(player)({ x: 0, y: -60 })).toBeNull()
  })

  it('shows the whole court behind the figures of a player', () => {
    const project = projector(player)
    for (const x of [-HALF_LENGTH, HALF_LENGTH])
      for (const y of [-HALF_WIDTH, HALF_WIDTH]) {
        const corner = project({ x, y })!
        expect(corner.x).toBeGreaterThan(0)
        expect(corner.x).toBeLessThan(1920)
        expect(corner.y).toBeLessThan(1080)
      }
  })

  it('moves between two views and reads analysis positions', () => {
    expect(mixCameras(from, player, 0)).toEqual(from)
    expect(mixCameras(from, player, 1).distance).toBeCloseTo(player.distance)
    expect(courtSpot({ x: 0, y: 0 })).toEqual({ x: -HALF_LENGTH, y: HALF_WIDTH })
  })
})
