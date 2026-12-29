import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachRally } from '~/lib/coach/coachDomain'
import { servingTeam } from './servingTeam'

const rally = {
  id: 'r',
  submission: { left_team_id: 'iran', right_team_id: 'taipei' },
} as unknown as CoachRally
const hit = (
  action_key: string,
  court_side: string | null,
  anchor_time_us = '1',
  rally_id = 'r',
) => ({
  action_key,
  court_side,
  anchor_time_us,
  rally_id,
  team_id: null,
})
const serves = (...action_events: ReturnType<typeof hit>[]) =>
  servingTeam({ action_events } as unknown as CoachMatchAnalytics, rally)

describe('who serves', () => {
  it('is the team at the end where the serve was struck', () => {
    expect(serves(hit('receive', 'left', '5'), hit('serve', 'right', '2'))).toBe('taipei')
    expect(serves(hit('serve', 'left'))).toBe('iran')
  })
  it('is the other team when only the reception was seen', () => {
    expect(serves(hit('receive', 'left'))).toBe('taipei')
  })
  it('stays open when nobody saw it', () => {
    expect(serves()).toBeNull()
    expect(serves(hit('attack', 'left'))).toBeNull()
    expect(serves(hit('serve', 'left', '1', 'another'))).toBeNull()
    expect(servingTeam(null, rally)).toBeNull()
  })
})
