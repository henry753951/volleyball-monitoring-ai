import { describe, expect, it } from 'vitest'
import type { CoachRally } from '~/lib/coach/coachDomain'
import {
  doubtAnswers,
  doubtOf,
  doubtsOf,
  nextToReview,
  pointSource,
  reviewReasons,
} from './rallyReview'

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
      ['r3', '不太確定誰得分'],
      ['r5', '沒抓到擊球'],
    ])
  })
  it('also doubts a point that the landing of the ball contradicts, until somebody says yes', () => {
    const checks = new Map([['r1', { state: 'conflict' as const, text: '落點不一致' }]])
    expect(doubtsOf([rally(1), rally(2)], checks).get('r1')).toEqual({
      text: '落點不一致',
      yes: 'left',
    })
    expect(doubtsOf([rally(1, { point_by_hand: true }), rally(2)], checks).size).toBe(0)
  })
  it('answers in the words of the question', () => {
    const ask = { question: '?', yes: '對，出界', no: '真的在場內' }
    const doubt = { text: '可能是出界', yes: 'right' as const, ask }
    const labels = doubtAnswers(rally(1), doubt, () => 'IRI').map(item => item.label)
    expect(labels).toEqual(['對，出界', '真的在場內', '沒人得分', '不是比賽'])
  })
  it('puts the answer that holds now first', () => {
    const pause = rally(1, { not_played: true })
    const answers = doubtAnswers(pause, doubtOf(pause)!, () => 'IRI')
    expect(doubtsOf([pause]).size).toBe(0)
    expect(answers[0]).toEqual({ point: 'pause', label: '不是比賽', yes: true })
    expect(answers).toHaveLength(4)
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
      '線索不夠，從整局比分推算',
      '人確認過',
      '看下一球由誰發球',
      '',
    ])
  })
})
