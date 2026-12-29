import { describe, expect, it } from 'vitest'
import { planHighlight } from '~/utils/replay/highlightScript'
import type { MotionMedia } from '~/utils/replay/motionLayers'
import { ballPath } from './ballPath'
import { rallyCrop } from './cameraPlan'
import type { BallFrames } from './tracks'

const FLAG = 1
/** A hard ball from the right to the left; the detector loses it on the way. */
const seenAt = (frame: number) => ({ x: 0.75 - (frame - 60) * 0.03, y: 0.3 + (frame - 60) * 0.02 })
const media = {
  width: 1920,
  height: 1080,
  frames: Array.from({ length: 160 }, () => ({ people: [], ball: null })),
} as unknown as MotionMedia
const pieces = (lost: number[]) =>
  [
    {
      startFrameIndex: 0n,
      frameCount: 160,
      courtKeypointFrameOffsets: [],
      ballFramePositions: Array.from({ length: 160 }, (_, i) => ({
        x: seenAt(i).x * 65535,
        y: seenAt(i).y * 65535,
      })),
      ballFlags: Array.from({ length: 160 }, (_, i) =>
        i < 60 || i > 80 || lost.includes(i) ? 0 : FLAG,
      ),
    },
  ] as unknown as BallFrames
const script = planHighlight({ hit: 1, dead: 80 / 60, film: 9 })
const edit = { trackId: null, hitFrame: 60, ball: seenAt(60), flightEndFrame: 80, fps: 60 }
const crops = (data: BallFrames) => {
  const own = { ...script }
  return Array.from({ length: 81 }, (_, i) =>
    rallyCrop(media, { ...edit, script: own, at: 1 + i / 240, struck: true }, seenAt(80), data),
  )
}

describe('the planned camera', () => {
  it('fills a gap in the way of the ball', () => {
    const path = ballPath(media, pieces([66, 67, 68, 69]), 60, 80)
    expect(path[7]!.x).toBeCloseTo(seenAt(67).x, 2)
    expect(path.every(Boolean)).toBe(true)
  })
  it('keeps a hard ball in the picture all the way, also where nobody saw it', () => {
    for (const lost of [[], [64, 65, 66, 67, 68, 69, 70, 71]])
      crops(pieces(lost)).forEach((crop, i) => {
        const ball = seenAt(60 + i / 4)
        expect(Math.abs(ball.x - crop.x) * crop.zoom).toBeLessThan(0.5)
        expect(Math.abs(ball.y - crop.y) * crop.zoom).toBeLessThan(0.5)
      })
  })
  it('goes with the ball and never back while it flies', () => {
    const path = crops(pieces([]))
    for (let i = 1; i < path.length; i++)
      expect(path[i]!.x).toBeLessThanOrEqual(path[i - 1]!.x + 1e-6)
  })
  it('does not leap when the film runs a little past the contact before it is held', () => {
    const own = { ...script }
    const at = (seconds: number, state: { impact?: number; struck?: boolean } = {}) =>
      rallyCrop(media, { ...edit, script: own, at: seconds, ...state }, seenAt(80), pieces([]))
    const held = Array.from({ length: 36 }, (_, i) => at(1.004, { impact: i / 36 }))
    const path = [at(0.995), at(1.004), ...held, at(1.004, { struck: true })]
    for (let i = 1; i < path.length; i++)
      expect(Math.abs(path[i]!.zoom / path[i - 1]!.zoom - 1)).toBeLessThan(0.03)
  })
})
