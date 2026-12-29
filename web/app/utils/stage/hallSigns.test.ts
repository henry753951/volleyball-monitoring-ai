import { expect, it } from 'vitest'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { hallSigns } from './hallSigns'

type Match = CoachMatchState['match']
const teams = [
  { id: 'h', name: 'Japan' },
  { id: 'a', name: 'Germany' },
]
function match(points: string, left = 'h'): Match {
  let [h, a] = [0, 0]
  const rallies = [...points].map((team, i) => {
    if (team === 'h') h++
    else a++
    return {
      id: `r${i}`,
      display_set_number: 1,
      display_ordinal: i + 1,
      scoring_team_id: team,
      left_score_after: left === 'h' ? h : a,
      right_score_after: left === 'h' ? a : h,
      submission: { left_team_id: left, right_team_id: left === 'h' ? 'a' : 'h' },
    }
  })
  return { teams, rallies, sets: [] } as unknown as Match
}

it('puts the names on the sides of this rally and tells a run that led to it', () => {
  const played = match('ahhhha', 'a')
  const signs = hallSigns(played, played.rallies[5])
  expect(signs?.left).toEqual({ name: 'Germany', note: '局數 0' })
  expect(signs?.right).toEqual({ name: 'Japan', note: '局數 0　連得 4 分' })
})

it('never gives away the point that is being played, nor a short run', () => {
  const played = match('ahhh')
  expect(hallSigns(played, played.rallies[3])?.left.note).toBe('局數 0')
  expect(hallSigns(played, null)).toBeNull()
})
