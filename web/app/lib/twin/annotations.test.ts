import { describe, expect, it } from 'vitest'
import { floorOf } from './annotations'

const box = (x: number, y: number, width: number, height: number) => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
]
const PICTURE = 1280 * 720

describe('floorOf', () => {
  it('keeps the floor and the players in it, not the crumbs', () => {
    const [floor, player, crumb] = [
      box(100, 300, 1000, 300),
      box(400, 350, 40, 90),
      box(5, 5, 9, 9),
    ]
    expect(floorOf([floor, player, crumb], PICTURE)).toEqual([floor, player])
  })

  it('shows nothing in a close-up, where only scraps are taken for the court', () => {
    expect(floorOf([box(10, 60, 130, 250), box(180, 380, 70, 30)], PICTURE)).toEqual([])
    expect(floorOf([], PICTURE)).toEqual([])
  })
})
