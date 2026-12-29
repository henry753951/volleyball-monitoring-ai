import { describe, expect, it } from 'vitest'
import { pointsOfSet, setStarts, type SetRally } from '../src/domain/set-points.js'

/** A set as it was played: every winner serves next, and that was seen clearly. */
const played = (winners: string, change: Record<number, Partial<SetRally>> = {}): SetRally[] =>
  Array.from(winners, (_, index) => ({
    served: index === 0 ? 0 : winners[index - 1] === 'L' ? 8 : -8,
    ended: 0,
    human: null,
    noPoint: false,
    pauseS: 21,
    ...change[index],
  }))
const read = (rallies: readonly SetRally[]) =>
  pointsOfSet(rallies, 25, 'by the next set').points.map(point => ({
    side: point?.side === 'LEFT' ? 'L' : 'R',
    missed: point?.missed ?? null,
  }))
const winners = `${'LLR'.repeat(10)}LLLLL`
const without = (index: number) => {
  const rallies = played(winners, { [index - 1]: { pauseS: 47 } })
  return rallies.filter((_, at) => at !== index)
}

describe('the points of a whole set', () => {
  it('follows the serves and gives the last point to who closes the set', () => {
    expect(
      read(played(winners))
        .map(point => point.side)
        .join(''),
    ).toBe(winners)
  })

  it('finds the rally that was not filmed and counts its point', () => {
    // Left won, then right won the rally that is missing, so right serves after the pause.
    const index = winners.indexOf('R', 12)
    const points = read(without(index))
    expect(points[index - 1]).toEqual({ side: 'L', missed: 'RIGHT' })
    expect(points.filter(point => point.missed)).toHaveLength(1)
  })

  it('does not invent a rally where the pause has no room for one', () => {
    const rallies = without(winners.indexOf('R', 12)).map(rally => ({ ...rally, pauseS: 21 }))
    expect(
      read(rallies)
        .slice(0, -1)
        .every(point => point.missed === null),
    ).toBe(true)
  })

  it('settles a serve that nobody saw by the end of the set', () => {
    // Rally 10 began during a replay; how the one before ended points to the wrong team.
    const rallies = played(winners, { 9: { ended: -1.1 }, 10: { served: 0 } })
    expect(read(rallies)[9]!.side).toBe('L')
  })

  it('keeps what a person said and leaves out what brought no point', () => {
    const rallies = played(winners, { 3: { human: 'RIGHT' }, 4: { noPoint: true } })
    const { points } = pointsOfSet(rallies, 25, null)
    expect(points[3]).toMatchObject({ side: 'RIGHT' })
    expect(points[4]).toBeNull()
  })

  it('demands nothing of a recording that stops in the middle of a set', () => {
    const { points, complete } = pointsOfSet(played('LRLRR'), 25, 'by the end of the match')
    expect(complete).toBe(false)
    expect(points.some(point => point?.missed)).toBe(false)
  })
})

describe('where a set begins', () => {
  const target = (played: number) => (played >= 4 ? 15 : 25)
  // Left opened the first set, so right opens the second.
  const next = `${'RRL'.repeat(6)}RR`
  const both = played(winners + next, { 0: { served: 8 }, [winners.length]: { served: -8 } })

  it('knows it from the count and the break when the teams stay on their sides', () => {
    const rested = both.map((rally, index) =>
      index === winners.length - 1 ? { ...rally, pauseS: 120 } : rally,
    )
    expect(setStarts(rested, target, false)).toEqual([winners.length])
  })

  it('knows it in a film without breaks by how the last rally ended', () => {
    const shown = both.map((rally, index) =>
      index === winners.length - 1 ? { ...rally, ended: 1.3 } : rally,
    )
    expect(setStarts(shown, target, false)).toEqual([winners.length])
  })

  it('stays quick through a whole match in which the teams never change sides', () => {
    // Serves that are not clear leave many counts open; a live match is judged every few seconds.
    const match = Array.from({ length: 4 }, () => both.slice(0, winners.length)).flat()
    const unclear = match.map((rally, index) => ({
      ...rally,
      served: rally.served * (index % 3 ? 0.4 : 0.1),
      pauseS: index % 7 ? 21 : 65,
    }))
    const begun = performance.now()
    setStarts(unclear, target, false)
    expect(performance.now() - begun).toBeLessThan(1_500)
  })

  it('leaves one set alone, whether it still runs or a change of sides ends it', () => {
    expect(setStarts(played(winners), target, true)).toEqual([])
    expect(setStarts(played(winners.slice(0, 20)), target, false)).toEqual([])
    expect(setStarts([], target, false)).toEqual([])
  })
})
