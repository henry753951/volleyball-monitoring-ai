import { describe, expect, it } from 'vitest'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { createServerClock, liveDelay } from './liveClock'
import { analysisBacklog, scoreProgressText } from '../match/scoreProgress'

describe('the delay of the live picture', () => {
  it('finds the clock of the server from whole seconds', () => {
    const clock = createServerClock()
    const ahead = 2_340
    expect(clock.offset()).toBeNull()
    for (let at = 1_000_000; at < 1_010_000; at += 470)
      clock.sample(new Date(Math.floor((at + ahead) / 1_000) * 1_000).toUTCString(), at)
    expect(Math.abs(clock.offset()! - ahead)).toBeLessThan(60)
  })
  it('is only told when it can be measured', () => {
    const facts = { playingDate: new Date(10_000), now: 13_000, offset: 1_000, ahead: 3 }
    expect(liveDelay(facts)).toEqual({ totalS: 4, bufferS: 3, shownAt: 10_000 })
    expect(liveDelay({ ...facts, offset: null })).toBeNull()
    expect(liveDelay({ ...facts, playingDate: null })).toBeNull()
  })
})

describe('how far the score is known', () => {
  const rally = (ordinal: number, winner: string | null, analysed = true) => ({
    display_set_number: 1,
    display_ordinal: ordinal,
    scoring_team_id: winner,
    processing_status: 'x',
    submission: {
      end_capture_time_us: String(ordinal * 10_000_000),
      analysis: analysed ? { status: 'completed' } : null,
    },
  })
  const match = (...rallies: unknown[]) =>
    ({
      rallies,
      captures: [{ id: 'c', status: 'live', started_at: new Date(0).toISOString() }],
    }) as unknown as CoachMatchState['match']
  it('names the last rally in the score and those still open', () => {
    expect(scoreProgressText(match())).toBeNull()
    expect(scoreProgressText(match(rally(1, null)))).toBe('第 1 球判定中')
    expect(scoreProgressText(match(rally(1, 'a'), rally(2, null)))).toBe(
      '比分算到第 1 球 · 第 2 球判定中',
    )
    expect(
      scoreProgressText(match(rally(1, null), rally(2, 'a'), rally(3, null), rally(4, null))),
    ).toBe('比分算到第 2 球 · 第 3–4 球判定中 · 1 球不知道誰得分')
  })
  it('counts the rallies without a result and how old the oldest is', () => {
    const open = match(rally(1, 'a'), rally(2, null, false), rally(3, null, false))
    expect(analysisBacklog(open, 50_000)).toEqual({ rallies: 2, behindS: 30 })
    expect(analysisBacklog(match(rally(1, 'a')), 50_000)).toEqual({ rallies: 0, behindS: 0 })
  })
})
