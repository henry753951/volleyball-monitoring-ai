import { describe, expect, it } from 'vitest'
import { hallPlaces } from './hallPlaces'
import type { MotionFrame } from '~/utils/replay/motionLayers'

const camera = { turn: 0, height: 14, distance: 20, screenX: 960, screenY: 600, light: 1 }
const view = { camera, width: 1920, height: 1080 }
const frame = (ball: number[] | null, id: number | null = 7) =>
  ({ ball, people: [{ id, ground: [4, 3, 0], height: 0 }] }) as unknown as MotionFrame

describe('places in the virtual hall', () => {
  it('finds a hit at the ball, left and right of the net, and higher when it is higher', () => {
    const { spotOf } = hallPlaces(view, undefined)
    const left = spotOf(frame([4, 4.5, 3]), 7)!
    const right = spotOf(frame([14, 4.5, 3]), 7)!
    expect(left.x).toBeLessThan(960)
    expect(right.x).toBeGreaterThan(960)
    expect(spotOf(frame([4, 4.5, 1]), 7)!.y).toBeGreaterThan(left.y)
  })
  it('takes the hands of the player when there is no ball, and nothing when nobody is known', () => {
    const { boxes, spotOf } = hallPlaces(view, frame(null))
    const hands = spotOf(frame(null), 7)!
    expect(Math.abs(hands.x - boxes[0]!.x - boxes[0]!.width / 2)).toBeLessThan(40)
    expect(hands.y).toBeLessThan(boxes[0]!.y)
    expect(spotOf(frame(null), null)).toBeNull()
    expect(spotOf(undefined, 7)).toBeNull()
  })
})
