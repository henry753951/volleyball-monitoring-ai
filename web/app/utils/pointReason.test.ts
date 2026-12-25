import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { pointReasons } from './pointReason'

const rally = (ordinal: number, winner: string | null, basis: string | null, more = {}) => ({
  id: `r${ordinal}`,
  display_set_number: 1,
  display_ordinal: ordinal,
  scoring_team_id: winner,
  scoring_basis: basis,
  ...more,
  submission: {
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
      who: '下一球由 Iran 發球，得分的隊發下一球',
      how: 'Iran 殺球後，對方碰到但沒接起來',
      short: '下一球由 Iran 發球',
    })
    expect(reasons.get('r2')).toMatchObject({
      who: '下一球是 Iran 接發，發球的是對面，得分的隊發下一球',
      how: '對方發球後沒有過去或出界',
    })
    expect(reasons.get('r3')!.who).toBe(
      '下一球看不出是哪邊發球，所以改看球員反應：球落地後是 Iran 在慶祝',
    )
  })
  it('says why nobody can tell, and what a person decided', () => {
    expect(reasons.get('r4')!.who).toBe('看不出誰得分：下一球沒抓到擊球')
    expect(reasons.get('r5')!.short).toBe('人工指定')
    expect(reasons.get('r6')!.short).toBe('後面沒有下一球可以看')
  })
})
