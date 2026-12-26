import { expect, it } from 'vitest'
import { carriedPlaces } from '../src/roles/provider-analysis-materializer.js'

const contact = (id: string, frame: number, trackId: number | null) => ({
  id,
  frame: BigInt(frame),
  trackId,
})
const next = { fps: 30, totalFrames: 300n, trackIds: new Set([1, 2, 7]) }

it('finds hits and people again after the start of a rally was moved', () => {
  const place = carriedPlaces(
    {
      startUs: 10_000_000n,
      contacts: [contact('a', 60, 4), contact('b', 90, 5), contact('c', 10, 6)],
    },
    {
      ...next,
      sameClip: false,
      startUs: 11_000_000n,
      contacts: [contact('x', 31, 1), contact('y', 60, 7)],
    },
  )
  expect(place.hit('a')).toBe('x')
  expect(place.hit('b')).toBe('y')
  expect(place.hit('c')).toBeNull()
  expect([place.track(4), place.track(5), place.track(6)]).toEqual([1, 7, null])
  // A second earlier in the picture; what was cut away is gone.
  expect(place.frame(45n)).toBe(15n)
  expect(place.frame(10n)).toBeNull()
})

it('leaves everything where it is when the same clip is analysed again', () => {
  const contacts = [contact('a', 60, 1)]
  const place = carriedPlaces(
    { startUs: 10_000_000n, contacts },
    { ...next, sameClip: true, startUs: 10_000_000n, contacts },
  )
  expect([place.hit('a'), place.track(2), place.track(9), place.frame(60n)]).toEqual([
    'a',
    2,
    null,
    60n,
  ])
})
