import { expect, it } from 'vitest'
import type { CoachMatchState } from '~/lib/coachDomain'
import { pointChecks } from './pointCheck'

const match = {
  teams: [
    { id: 'iri', name: 'IRI' },
    { id: 'alg', name: 'ALG' },
  ],
  rallies: [
    { id: 'same', scoring_team_id: 'iri' },
    { id: 'other', scoring_team_id: 'alg' },
    { id: 'unseen', scoring_team_id: 'iri' },
    { id: 'pause', scoring_team_id: null, not_played: true },
  ],
} as unknown as CoachMatchState['match']
const landing = (rally_id: string) =>
  ({ rally_id, x: 3, y: 4, place: 'in', winner_team_id: 'iri' }) as const

it('tells whether the landing of the ball fits the point', () => {
  const checks = pointChecks(match, [landing('same'), landing('other')])
  expect(checks.get('same')).toEqual({ state: 'agree', text: '落點一致：球落在 ALG 場內' })
  expect(checks.get('other')?.state).toBe('conflict')
  expect(checks.get('other')?.text).toContain('像是 IRI 得分')
  expect(checks.get('unseen')?.state).toBe('none')
  expect(checks.has('pause')).toBe(false)
})
