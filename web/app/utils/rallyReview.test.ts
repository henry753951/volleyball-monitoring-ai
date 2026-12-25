import { describe, expect, it } from 'vitest'
import type { CoachRally } from '~/lib/coachDomain'
import { nextToReview, pointSource, reviewReasons } from './rallyReview'

const rally = (ordinal: number, facts: Record<string, unknown> = {}) =>
  ({
    id: `r${ordinal}`,
    display_set_number: 1,
    display_ordinal: ordinal,
    processing_status: 'completed',
    scoring_basis: 'next_serve',
    ...facts,
    submission: {
      scoring_court_side: 'left',
      analysis: { status: 'completed', contact_count: 4 },
      ...((facts.submission as object) ?? {}),
    },
  }) as unknown as CoachRally
const open = { submission: { scoring_court_side: null }, scoring_basis: null }

describe('what a person should look at', () => {
  const rallies = [
    rally(1),
    rally(2, open),
    rally(3, { scoring_basis: 'team_activity' }),
    rally(4, { ...open, point_by_hand: true }),
    rally(5, { submission: { analysis: { status: 'completed', contact_count: 0 } } }),
    rally(6, open),
  ]
  it('names the reason, but not for the newest rally or for what a person decided', () => {
    expect([...reviewReasons(rallies)]).toEqual([
      ['r2', '不知道誰得分'],
      ['r3', '看不到誰發下一球，是看球員慶祝判的'],
      ['r5', '沒抓到擊球'],
    ])
  })
  it('goes to the next one and starts over', () => {
    expect(nextToReview(rallies, null)?.id).toBe('r2')
    expect(nextToReview(rallies, 'r3')?.id).toBe('r5')
    expect(nextToReview(rallies, 'r5')?.id).toBe('r2')
    expect(nextToReview([rally(1)], 'r1')).toBeNull()
  })
  it('says who gave the point', () => {
    expect(rallies.map(pointSource)).toEqual([
      '看下一球由誰發球',
      '',
      '看哪隊在慶祝',
      '人工改的',
      '看下一球由誰發球',
      '',
    ])
  })
})
