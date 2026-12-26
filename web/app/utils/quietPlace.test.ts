import { describe, expect, it } from 'vitest'
import { quietPlace } from './quietPlace'

const room = { x: 40, y: 40, width: 1840, height: 900 }
const size = { width: 260, height: 80 }
const covers = (rect: { x: number; y: number }, spot: { x: number; y: number }) =>
  spot.x > rect.x &&
  spot.x < rect.x + size.width &&
  spot.y > rect.y &&
  spot.y < rect.y + size.height

describe('a word beside a hit', () => {
  it('hides neither the ball nor the way it takes nor a player', () => {
    const at = { x: 900, y: 400 }
    const path = Array.from({ length: 20 }, (_, index) => ({
      x: 900 + index * 30,
      y: 400 - index * 8,
    }))
    const players = [
      { x: 820, y: 420, width: 90, height: 220 },
      { x: 600, y: 380, width: 90, height: 220 },
    ]
    const rect = quietPlace(size, at, players, path, room)!
    for (const spot of [at, ...path]) expect(covers(rect, spot)).toBe(false)
    for (const player of players)
      expect(
        rect.x + size.width <= player.x ||
          rect.x >= player.x + 90 ||
          rect.y + size.height <= player.y,
      ).toBe(true)
  })
  it('stays on the screen', () => {
    const rect = quietPlace(size, { x: 5, y: 5 }, [], [], room)!
    expect(rect.x).toBeGreaterThanOrEqual(40)
    expect(rect.y).toBeGreaterThanOrEqual(40)
  })
})

it('never lies on another part of the picture', () => {
  const room = { x: 0, y: 0, width: 1_000, height: 600 }
  const size = { width: 300, height: 80 }
  const score = { x: 300, y: 100, width: 400, height: 200 }
  const place = quietPlace(size, { x: 500, y: 250 }, [], [], room, [score])!
  const apart =
    place.x + size.width <= score.x ||
    place.x >= score.x + score.width ||
    place.y + size.height <= score.y ||
    place.y >= score.y + score.height
  expect(apart).toBe(true)
  expect(quietPlace(size, { x: 500, y: 250 }, [], [], room, [room])).toBeNull()
})
