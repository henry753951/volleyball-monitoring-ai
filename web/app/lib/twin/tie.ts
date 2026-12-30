import { mapLazily } from '@volleyball-monitoring/contracts'
import type { MotionFrame, MotionMedia } from '~/utils/replay/motionLayers'
import { inPicture, motionPerson } from '~/utils/replay/motionLayers'
import { ease, IN_REACH, type Contact } from './refine'

/** In heights of the player: closer than this the hand is at the ball in the picture. */
const AT_BALL = 0.35
/** Farther off, the arm was hidden or measured badly: then the ball is within reach. Along the floor and up from the shoulder. */
const ASIDE_M = 0.35
const UP_M = [0.35, 0.78] as const
const SAVE_M = [-0.8, 0.78] as const
/** From the wrist to the middle of the ball. */
const HAND_M = 0.24
/** Farther off it is another player: the flight itself is known better than this. */
const MOST_M = 2.5
/** After the last touch the ball finds back to its own way. */
const FREE_FRAMES = 45

const same = (a: number[], b: number[]) => a.every((value, axis) => value === b[axis])
const complete = (point: number[] | null | undefined): point is number[] =>
  !!point && point.length >= 3 && point.every(Number.isFinite)

/** Where the ball must have been: at the hand that touched it. Null when that was not seen. */
function atHand(media: MotionMedia, hit: Contact) {
  const person = motionPerson(media.frames, hit.frame, hit.trackId)
  if (!person?.xyz || !inPicture(person) || !person.ground || !hit.ball) return null
  const tall = Math.max(1, person.box[3]! - person.box[1]!)
  const far = [9, 10].map(wrist => {
    const hand = person.uv[wrist]
    return hand && complete(person.xyz![wrist])
      ? Math.hypot(hand[0]! - hit.ball!.x * media.width, hand[1]! - hit.ball!.y * media.height) /
          tall
      : Infinity
  })
  const side = far[0]! <= far[1]! ? 0 : 1
  if (far[side]! > IN_REACH) return null
  const wrist = person.xyz[9 + side]!
  if (far[side]! <= AT_BALL) {
    const elbow = person.xyz[7 + side]
    const arm = complete(elbow) ? wrist.map((value, axis) => value - elbow[axis]!) : [0, 0, 1]
    const size = Math.hypot(...arm) || 1
    return wrist.map((value, axis) => value + (arm[axis]! / size) * HAND_M)
  }
  const shoulder = person.xyz[5 + side]
  const ball = media.frames[hit.frame]?.ball
  if (!complete(shoulder)) return null
  const [x, y, z] = complete(ball)
    ? ball.map((value, axis) => value - shoulder[axis]!)
    : [0, 0, 0.7]
  const near = Math.min(1, ASIDE_M / (Math.hypot(x!, y!) || 1))
  const [low, high] =
    hit.group === 'attack' || hit.group === 'serve' || hit.group === 'block' ? UP_M : SAVE_M
  return [
    shoulder[0]! + x! * near,
    shoulder[1]! + y! * near,
    shoulder[2]! + Math.max(low, Math.min(high, z!)),
  ]
}

const saved = new WeakMap<MotionMedia, { key: string; media: MotionMedia }>()

/**
 * One camera tells well where the ball is in the picture, and badly how far away it is. The player
 * stands on the floor, so that is known. At every touch the ball goes to the hand; between two
 * touches the correction runs from the one to the other. For drawing only.
 */
export function tieBall(media: MotionMedia, hits: readonly Contact[]): MotionMedia {
  const key = hits.map(hit => `${hit.frame}/${hit.trackId}/${hit.ball?.x}/${hit.ball?.y}`).join()
  const known = saved.get(media)
  if (known?.key === key) return known.media
  const { frames } = media
  const ties = hits
    .toSorted((a, b) => a.frame - b.frame)
    .flatMap(hit => {
      const hand = atHand(media, hit)
      if (!hand) return []
      const ball = frames[hit.frame]?.ball
      const off = complete(ball) ? hand.map((value, axis) => value - ball[axis]!) : [0, 0, 0]
      return Math.hypot(...off) > MOST_M ? [] : [{ frame: hit.frame, hand, off }]
    })
  let result = media
  if (ties.length) {
    const offset = (frame: number) => {
      const after = ties.findIndex(tie => tie.frame >= frame)
      const next = ties[after]
      const before = after < 0 ? ties.at(-1) : ties[after - 1]
      if (!before)
        return next!.off.map(value => value * ease(1 - (next!.frame - frame) / FREE_FRAMES))
      if (!next)
        return before.off.map(value => value * ease(1 - (frame - before.frame) / FREE_FRAMES))
      const share = (frame - before.frame) / Math.max(1, next.frame - before.frame)
      return before.off.map((value, axis) => value + (next.off[axis]! - value) * share)
    }
    const hands = new Map(ties.map(tie => [tie.frame, tie.hand]))
    result = {
      ...media,
      frames: mapLazily(frames, (frame, index): MotionFrame => {
        const hand = hands.get(index)
        if (hand) return { ...frame, ball: hand }
        if (!complete(frame.ball)) return frame
        const off = offset(index)
        const ball = frame.ball.map((value, axis) => value + off[axis]!)
        // Never under the floor.
        ball[2] = Math.max(Math.min(frame.ball[2]!, 0.1), ball[2]!)
        return same(ball, frame.ball) ? frame : { ...frame, ball }
      }),
    }
  }
  saved.set(media, { key, media: result })
  return result
}
