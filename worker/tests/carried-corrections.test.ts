import { expect, it } from 'vitest'
import { carriedPlaces } from '../src/roles/provider-analysis-materializer.js'
import { matchTracks } from '../src/roles/track-matches.js'

const contact = (id: string, frame: number) => ({ id, frame: BigInt(frame) })
const next = { fps: 30, totalFrames: 300n }

it('finds hits again after the start of a rally was moved', () => {
  const place = carriedPlaces(
    {
      startUs: 10_000_000n,
      contacts: [contact('a', 60), contact('b', 90), contact('c', 10)],
    },
    {
      ...next,
      sameClip: false,
      startUs: 11_000_000n,
      contacts: [contact('x', 31), contact('y', 60)],
    },
  )
  expect(place.hit('a')).toBe('x')
  expect(place.hit('b')).toBe('y')
  expect(place.hit('c')).toBeNull()
  expect(place.shift).toBe(-30)
  // A second earlier in the picture; what was cut away is gone.
  expect(place.frame(45n)).toBe(15n)
  expect(place.frame(10n)).toBeNull()
})

it('leaves everything where it is when the same clip is analysed again', () => {
  const contacts = [contact('a', 60)]
  const place = carriedPlaces(
    { startUs: 10_000_000n, contacts },
    { ...next, sameClip: true, startUs: 10_000_000n, contacts },
  )
  expect([place.hit('a'), place.frame(60n)]).toEqual(['a', 60n])
})

/** People who walk along a line, 100 frames; `numbers` are their tracks. */
const film = (numbers: number[], from = 0) => {
  const frames = Array.from({ length: 100 }, (_, frame) =>
    numbers.map((_id, person) => {
      const x = 1_000 + person * 3_000 + (frame + from) * 20
      return { x1: x, y1: 1_000, x2: x + 1_500, y2: 5_000 }
    }),
  )
  return {
    fpsNum: 30,
    fpsDen: 1,
    totalFrames: 100n,
    frameOffsets: Array.from({ length: 101 }, (_, frame) => frame * numbers.length),
    trackIds: frames.flatMap(() => numbers),
    frameBboxes: frames.flat(),
  }
}

it('finds people again where they stand, whatever number they got', () => {
  expect(matchTracks(film([4, 9]), film([9, 4]))).toEqual(
    new Map([
      [4, 9],
      [9, 4],
    ]),
  )
  // Cut twenty frames later: what was frame 20 is frame 0 now.
  expect(matchTracks(film([1, 2]), film([5, 6], 20), -20).get(2)).toBe(6)
  // Nobody stands there any more.
  expect(matchTracks(film([1]), film([1], 90)).size).toBe(0)
})
