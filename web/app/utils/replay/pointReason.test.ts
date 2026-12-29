import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { pointReasons } from './pointReason'

const rally = (ordinal: number, winner: string | null, basis: string | null, more = {}) => ({
  id: `r${ordinal}`,
  display_set_number: 1,
  display_ordinal: ordinal,
  scoring_team_id: winner,
  scoring_basis: basis,
  ...more,
  submission: {
    left_team_id: 'a',
    right_team_id: 'b',
    analysis: { status: 'completed' },
    end_capture_time_us: String(ordinal * 30_000_000),
    clip: { start_capture_time_us: String(ordinal * 30_000_000 - 10_000_000) },
  },
})
const match = {
  teams: [
    { id: 'a', name: 'Iran' },
    { id: 'b', name: 'Algeria' },
  ],
  rallies: [
    rally(1, 'a', 'next_serve'),
    rally(2, 'b', 'next_serve'),
    rally(3, 'a', 'team_activity'),
    rally(4, null, null),
    rally(5, 'b', null, { point_by_hand: true }),
    rally(6, null, null),
  ],
} as unknown as CoachMatchState['match']
const hit = (ordinal: number, action: string, team: string | null, more = {}) => ({
  rally_id: `r${ordinal}`,
  action_key: action,
  team_id: team,
  outcome: 'unknown',
  ...more,
})
const analytics = {
  players: [],
  action_events: [
    hit(1, 'spike', 'a', { wins_rally: true }),
    hit(1, 'receive', 'b'),
    hit(2, 'serve', 'a', { outcome: 'lost' }),
    hit(3, 'receive', 'a'),
    hit(4, 'serve', null),
    hit(6, 'serve', 'b'),
  ],
} as unknown as CoachMatchAnalytics

describe('what a point is based on', () => {
  const reasons = pointReasons(match, analytics)
  it('names the rule and what was seen', () => {
    expect(reasons.get('r1')).toEqual({
      who: '下一球由 Iran 發球',
      how: 'Iran 殺球後，對方沒接起來',
      short: '下一球由 Iran 發球',
    })
    expect(reasons.get('r2')).toMatchObject({
      who: '下一球 Iran 接發',
      how: '對手發球失誤',
    })
    expect(reasons.get('r3')!.who).toBe('線索不夠，從整局比分推算 Iran 得分')
  })
  it('says why nobody can tell, and what a person decided', () => {
    expect(reasons.get('r4')!.who).toBe('看不出誰得分：下一球沒抓到擊球')
    expect(reasons.get('r5')!.short).toBe('手動改的')
    expect(reasons.get('r6')!.short).toBe('最後一球')
  })
})
