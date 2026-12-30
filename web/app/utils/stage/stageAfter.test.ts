import { describe, expect, it } from 'vitest'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { afterChoices, afterFor, rallyAfter, restScene } from './stageAfter'

const rally = (setNumber: number, ordinal: number, status = 'completed') => ({
  id: `${setNumber}-${ordinal}`,
  display_set_number: setNumber,
  display_ordinal: ordinal,
  submission: { clip: { id: 'clip', status } },
})
const match = {
  rallies: [rally(2, 2), rally(2, 1, 'failed'), rally(1, 2), rally(1, 1)],
} as unknown as CoachMatchState['match']
const values = (kind: 'rally' | 'reel', live: boolean) =>
  afterChoices(kind, live).map(choice => choice.value)

describe('what follows a replay', () => {
  it('offers only what makes sense', () => {
    expect(values('rally', true)).toEqual(['match', 'score', 'next', 'repeat'])
    expect(values('reel', false)).toEqual(['score', 'repeat'])
  })
  it('replaces a choice that is not possible here', () => {
    expect(afterFor('match', 'reel', true)).toBe('match')
    expect(afterFor('match', 'reel', false)).toBe('score')
    expect(afterFor('next', 'reel', false)).toBe('score')
    expect(afterFor('next', 'rally', false)).toBe('next')
    expect(restScene(false, false)).toEqual({ kind: 'sets' })
    expect(restScene(true, false)).toEqual({ kind: 'live' })
    // The programme goes on, whatever was put on air in between.
    expect(restScene(true, true)).toEqual({ kind: 'auto' })
    expect(afterChoices('rally', false, true)[0]).toMatchObject({
      value: 'match',
      label: '回自動導播',
    })
  })
  it('goes on over the end of a set to the next rally that can be played', () => {
    const next = (rallyId: string) => rallyAfter(match, { kind: 'rally', rallyId })
    expect(next('1-1')).toEqual({ kind: 'rally', rallyId: '1-2' })
    expect(next('1-2')).toEqual({ kind: 'rally', rallyId: '2-2' })
    expect(next('2-2')).toBeNull()
    expect(rallyAfter(match, { kind: 'live' })).toBeNull()
  })
})
