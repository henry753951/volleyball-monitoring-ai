import { expect, it } from 'vitest'
import type { MotionMedia } from '~/utils/replay/motionLayers'
import { tieBall } from './tie'

const joints = (x: number, y: number) =>
  Array.from({ length: 17 }, (_, i) => [x, y, i === 7 || i === 8 ? 2.2 : 2.5])
const media = (): MotionMedia =>
  ({
    version: 1,
    runId: 'r',
    width: 1920,
    height: 1080,
    frames: Array.from({ length: 200 }, () => ({
      // Seen in the right place of the picture, but two metres too far away.
      ball: [4, 6, 2.7],
      people: [
        {
          id: 1,
          sourceId: 1,
          box: [900, 300, 1000, 500],
          uv: Array.from({ length: 17 }, () => [950, 310]),
          ground: [4, 4, 0],
          xyz: joints(4, 4),
        },
      ],
    })),
  }) as unknown as MotionMedia
const hit = (frame: number, x = 950 / 1920) => ({
  frame,
  trackId: 1,
  group: 'attack' as const,
  ball: { x, y: 310 / 1080 },
})

it('puts the ball into the hand at a touch and lets it find its own way back', () => {
  const film = media()
  const tied = tieBall(film, [hit(60), hit(100)])
  const at = (index: number) => tied.frames[index]!.ball!
  expect(at(60)[1]).toBeCloseTo(4)
  expect(at(60)[2]).toBeCloseTo(2.74)
  expect(at(80)[1]).toBeCloseTo(4)
  expect(at(120)[1]).toBeGreaterThan(4.1)
  expect(at(190)).toEqual([4, 6, 2.7])
  expect(film.frames[60]!.ball).toEqual([4, 6, 2.7])
  // The same people, so nothing about them has to be worked out again.
  expect(tied.frames[60]!.people).toBe(film.frames[60]!.people)
})

it('changes nothing where no hand was seen at the ball', () => {
  const film = media()
  expect(tieBall(film, [hit(60, 0.1)])).toBe(film)
  expect(tieBall(film, [{ ...hit(60), trackId: null }])).toBe(film)
  // Somebody who is only remembered has no hand to look at.
  Object.assign(film.frames[60]!.people[0]!, { held: true, foot: [950, 500] })
  expect(tieBall(film, [hit(60)])).toBe(film)
})

it('uses a hand that was seen while the lines of the court were not found', () => {
  const film = media()
  Object.assign(film.frames[60]!.people[0]!, { held: true, foot: null })
  expect(tieBall(film, [hit(60)]).frames[60]!.ball![1]).toBeCloseTo(4)
})
