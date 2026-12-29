import { expect, it } from 'vitest'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { pointChecks } from './pointCheck'

const match = {
  teams: [
    { id: 'iri', name: 'IRI' },
    { id: 'alg', name: 'ALG' },
  ],
  rallies: [
    { id: 'same', scoring_team_id: 'iri' },
    { id: 'other', scoring_team_id: 'alg', scoring_basis: 'next_serve' },
    { id: 'unseen', scoring_team_id: 'iri' },
    { id: 'pause', scoring_team_id: null, not_played: true },
  ],
} as unknown as CoachMatchState['match']
const landing = (rally_id: string) =>
  ({ rally_id, x: 3, y: 4, place: 'in', winner_team_id: 'iri' }) as const

it('tells whether the landing of the ball fits the point', () => {
  const checks = pointChecks(match, [landing('same'), landing('other')])
  expect(checks.get('same')).toEqual({ state: 'agree', text: '球落在 ALG 場內' })
  // ALG has the point although the ball seemed to come down in its own court.
  expect(checks.get('other')).toMatchObject({
    state: 'conflict',
    ask: { yes: '對，出界，ALG 得分', no: '真的在場內，IRI 得分' },
  })
  expect(checks.get('other')?.ask?.question).toContain('下一球由 ALG 發球')
  expect(checks.has('unseen')).toBe(false)
  expect(checks.has('pause')).toBe(false)
})
