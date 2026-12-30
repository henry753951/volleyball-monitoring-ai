import { describe, expect, it } from 'vitest'
import { inferOutcomes, type OutcomeRally } from '../src/domain/rally-outcome.js'
import { seenServe, withSeenServes } from '../src/domain/seen-serves.js'

const S = 1_000_000n
const rally = (index: number, change: Partial<OutcomeRally> = {}): OutcomeRally => ({
  id: `r${index}`,
  programId: 'video',
  setNumber: 1,
  startUs: BigInt(index) * 30n * S,
  endUs: BigInt(index) * 30n * S + 10n * S,
  human: null,
  firstContact: { courtX: -0.04, isServe: true },
  sidesChanged: false,
  signs: null,
  ...change,
})
const seen = (second: number, side: 'LEFT' | 'RIGHT', programId = 'video') => ({
  programId,
  startUs: BigInt(second) * S,
  side,
})
const points = (rallies: OutcomeRally[]) =>
  Object.fromEntries([...inferOutcomes(rallies, false)].map(([id, { side }]) => [id, side]))

describe('a serve that was just seen', () => {
  it('belongs to the rally that it opens', () => {
    const [first, second] = [rally(0), rally(1)]
    const serves = [seen(29, 'RIGHT')]
    expect(seenServe(second, serves)?.side).toBe('RIGHT')
    expect(seenServe(first, serves)).toBeUndefined()
  })

  it('decides the point before it while its rally is still being played', () => {
    const played = [rally(0), rally(1)]
    expect(points(withSeenServes(played, []))).toEqual({ r0: 'LEFT' })
    expect(points(withSeenServes(played, [seen(59, 'RIGHT')]))).toEqual({
      r0: 'LEFT',
      r1: 'RIGHT',
    })
  })

  it('keeps deciding it while the rally is cut and analysed', () => {
    const waiting = rally(2, { firstContact: null, waiting: true })
    const played = [rally(0), rally(1), waiting]
    expect(points(played)).toEqual({ r0: 'LEFT' })
    expect(points(withSeenServes(played, [seen(59, 'RIGHT')]))).toEqual({
      r0: 'LEFT',
      r1: 'RIGHT',
    })
  })

  it('counts beside the analysis, also where no touch was found', () => {
    const analysed = [rally(0), rally(1, { firstContact: null })]
    expect(points(analysed)).toEqual({})
    expect(points(withSeenServes(analysed, [seen(29, 'RIGHT')], true)).r0).toBe('RIGHT')
    // Two signs that say the opposite leave the point open until the whole set tells it.
    expect(points(withSeenServes([rally(0), rally(1)], [seen(29, 'RIGHT')])).r0).toBeUndefined()
  })

  it('adds nothing after the end, and never speaks for another recording', () => {
    const analysed = [rally(0), rally(1)]
    expect(withSeenServes(analysed, [seen(59, 'RIGHT')], true)).toEqual(analysed)
    expect(withSeenServes(analysed, [seen(59, 'RIGHT', 'other')])).toEqual(analysed)
    expect(withSeenServes([], [seen(1, 'LEFT')])).toEqual([])
  })
})
