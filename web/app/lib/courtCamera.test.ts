import { describe, expect, it } from 'vitest'
import { courtSpot, HALF_LENGTH, HALF_WIDTH, projector } from './courtCamera'

describe('court camera', () => {
  const player = { turn: -24, height: 27, distance: 27.5, screenX: 960, screenY: 640, light: 1 }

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

  it('shows the whole court', () => {
    const project = projector(player)
    for (const x of [-HALF_LENGTH, HALF_LENGTH])
      for (const y of [-HALF_WIDTH, HALF_WIDTH]) {
        const corner = project({ x, y })!
        expect(corner.x).toBeGreaterThan(0)
        expect(corner.x).toBeLessThan(1920)
        expect(corner.y).toBeLessThan(1080)
      }
  })

  it('reads analysis positions', () => {
    expect(courtSpot({ x: 0, y: 0 })).toEqual({ x: -HALF_LENGTH, y: HALF_WIDTH })
  })
})
