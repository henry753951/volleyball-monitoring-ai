import { describe, expect, it } from 'vitest'
import {
  namesFromNumbers,
  numbersFromPeople,
  readJerseyNumbers,
} from '../src/services/jersey-names.js'

const track = (trackId: number, teamId: string | null, first = 0n, last = 100n) => ({
  trackId,
  teamId,
  first,
  last,
})
const roster = [
  { id: 'iran-7', teamId: 'iran', jerseyNumber: '07' },
  { id: 'algeria-7', teamId: 'algeria', jerseyNumber: '7' },
]

describe('names from shirt numbers', () => {
  it('reads only complete rows', () => {
    expect(
      readJerseyNumbers({
        extensions: { jersey_numbers: [{ track_id: 1, number: 7, score: 9 }, { number: 3 }, null] },
      }),
    ).toEqual([{ trackId: 1, number: '7', score: 9 }])
    expect(readJerseyNumbers(null)).toEqual([])
  })

  it('looks for the number in the team on that side', () => {
    const numbers = [
      { trackId: 1, number: '7', score: 9 },
      { trackId: 2, number: '7', score: 8 },
      { trackId: 3, number: '99', score: 30 },
      { trackId: 4, number: '7', score: 30 },
    ]
    const tracks = [track(1, 'iran'), track(2, 'algeria'), track(3, 'iran'), track(4, null)]
    expect([...namesFromNumbers(numbers, tracks, roster, new Map())]).toEqual([
      [1, 'iran-7'],
      [2, 'algeria-7'],
    ])
  })

  it('gives a player one place at a time, the clearer one, after what a person said', () => {
    const numbers = [
      { trackId: 1, number: '7', score: 6 },
      { trackId: 2, number: '7', score: 40 },
      { trackId: 3, number: '7', score: 8 },
    ]
    const tracks = [track(1, 'iran'), track(2, 'iran'), track(3, 'iran', 200n, 300n)]
    expect([...namesFromNumbers(numbers, tracks, roster, new Map())]).toEqual([
      [2, 'iran-7'],
      [3, 'iran-7'],
    ])
    expect([...namesFromNumbers(numbers, tracks, roster, new Map([[1, 'iran-7']]))]).toEqual([
      [3, 'iran-7'],
    ])
    expect([...namesFromNumbers(numbers, tracks, roster, new Map([[2, null]]))]).toEqual([
      [3, 'iran-7'],
      [1, 'iran-7'],
    ])
  })
})

describe('numbers only a person knows', () => {
  const roster = [
    { id: 'p1', teamId: 'a', jerseyNumber: '1' },
    { id: 'p2', teamId: 'a', jerseyNumber: '2' },
  ]
  it('gives a number that is not in the roster to the player who was named', () => {
    expect(numbersFromPeople([{ teamId: 'a', number: '19', rosterEntryId: 'p1' }], roster)).toEqual(
      [{ id: 'p1', teamId: 'a', jerseyNumber: '19' }],
    )
  })
  it('keeps out of numbers that belong to somebody and of names that do not agree', () => {
    expect(numbersFromPeople([{ teamId: 'a', number: '2', rosterEntryId: 'p1' }], roster)).toEqual(
      [],
    )
    expect(
      numbersFromPeople(
        [
          { teamId: 'a', number: '19', rosterEntryId: 'p1' },
          { teamId: 'a', number: '19', rosterEntryId: 'p2' },
        ],
        roster,
      ),
    ).toEqual([])
  })
})
