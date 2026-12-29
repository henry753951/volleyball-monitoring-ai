import { describe, expect, it } from 'vitest'
import { mapLazily, packMotion, unpackMotion, type PackedMotionMedia } from '../src/motion-pack.js'

type Person = PackedMotionMedia['frames'][number]['people'][number]
const person = (id: number, t: number, more: Partial<Person> = {}): Person => ({
  id,
  sourceId: id + 40,
  box: [100.1 + t, 200.2, 150.3 + t, 400.4],
  uv: Array.from({ length: 17 }, (_, k) => [100 + k + t * 0.3, 200 - k * 1.1]),
  xyz: Array.from({ length: 17 }, (_, k) => [-1.234 + t * 0.01, 4.5, k * 0.111]),
  ground: [-1.234 + t * 0.01, 4.5, 0],
  foot: [120.5, 399.9],
  height: 0.35,
  prob: 0.932,
  airborne: false,
  steady: true,
  action: 'spike',
  detail: 'ready',
  body: 'standing',
  skill: 'none',
  ...more,
})
const media: PackedMotionMedia = {
  version: 1,
  runId: 'run',
  sha256: 'sha',
  width: 1920,
  height: 1080,
  frames: [
    { people: [person(1, 0), person(2, 5)], phase: 'dead', group: null, ball: null },
    {
      people: [person(2, 6), person(1, 1)],
      phase: 'play',
      group: 'left set',
      ball: [1.25, 2.5, 3],
    },
    {
      people: [person(1, 2, { xyz: null, ground: null, height: null, airborne: true })],
      phase: 'play',
      group: 'left set',
      ball: null,
    },
    { people: [], phase: null, group: null, ball: null },
    {
      people: [person(1, 9, { id: null, held: true, steady: undefined, foot: null })],
      phase: 'play',
      group: null,
      ball: [-0.5, 9.001, 0],
    },
  ],
}
/** To the millimetre and a tenth of a pixel. */
const rounded = (value: unknown): unknown =>
  typeof value === 'number'
    ? Math.round(value * 1000) / 1000
    : Array.isArray(value)
      ? value.map(rounded)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .filter(([, item]) => item !== undefined)
              .map(([key, item]) => [
                key,
                ['box', 'uv', 'foot'].includes(key) && item
                  ? (item as number[][]).flat().map(number => Math.round(number * 10) / 10)
                  : rounded(item),
              ]),
          )
        : value

describe('packed motion', () => {
  it('gives back what was packed, also after somebody left, came back or lost a place', () => {
    const back = unpackMotion(packMotion(media))
    expect(back.frames).toHaveLength(5)
    expect({ ...back, frames: back.frames.map(rounded) }).toEqual({
      ...media,
      frames: media.frames.map(rounded),
    })
  })
  it('gives the same frame to whoever looks twice', () => {
    const { frames } = unpackMotion(packMotion(media))
    expect(frames[1]).toBe(frames[1])
    expect(Array.isArray(frames)).toBe(true)
    const tied = mapLazily(frames, frame => ({ ...frame, ball: [0, 0, 0] }))
    expect(tied[1]!.ball).toEqual([0, 0, 0])
    expect(tied[1]!.people).toBe(frames[1]!.people)
    expect(tied).toHaveLength(5)
  })
  it('refuses what was cut off instead of reading on for ever', () => {
    const whole = packMotion(media)
    for (const length of [whole.length - 1, whole.length - 200, 9])
      expect(() => unpackMotion(whole.slice(0, length))).toThrow()
    // The last number goes on where nothing follows.
    const open = whole.slice()
    open[open.length - 1] = 255
    expect(() => unpackMotion(open)).toThrow('cut off')
  })
  it('refuses a person of another shape instead of writing nonsense', () => {
    const odd = {
      ...media,
      frames: [{ ...media.frames[0]!, people: [person(1, 0, { uv: [[1, 2]] })] }],
    }
    expect(() => packMotion(odd)).toThrow('usual shape')
    expect(() => unpackMotion(new TextEncoder().encode('{"version":1}'))).toThrow()
  })
})
