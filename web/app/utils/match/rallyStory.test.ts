import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  fitsFilter,
  pointRuns,
  rallyStories,
  setLead,
  storyHead,
  workNote,
  type RallyStory,
} from './rallyStory'

const rally = (ordinal: number, winner: string | null, score: [number, number]) => ({
  id: `r${ordinal}`,
  display_set_number: 1,
  display_ordinal: ordinal,
  processing_status: 'completed',
  scoring_team_id: winner,
  left_score_after: score[0],
  right_score_after: score[1],
  submission: {
    left_team_id: 'a',
    right_team_id: 'b',
    contact_count: 0,
    analysis: { status: 'completed', contact_count: 2 },
    clip: {
      status: 'completed',
      duration_us: '9000000',
      start_capture_time_us: '1000000',
      end_capture_time_us: '10000000',
    },
  },
})
const match = {
  teams: [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
  ],
  rallies: [
    rally(2, 'b', [1, 1]),
    rally(1, 'a', [1, 0]),
    rally(3, 'a', [2, 1]),
    rally(4, null, [2, 1]),
  ],
} as unknown as CoachMatchState['match']
const analytics = {
  players: [{ roster_entry_id: 'p', team_id: 'a', jersey_number: '8', name: 'Eight' }],
  action_events: [
    { rally_id: 'r1', action_key: 'serve', outcome: 'won', roster_entry_id: 'p', wins_rally: true },
    { rally_id: 'r2', action_key: 'serve', outcome: 'lost', team_id: 'a', roster_entry_id: null },
    { rally_id: 'r2', action_key: 'hit', outcome: 'unknown', team_id: null, roster_entry_id: null },
    { rally_id: 'r3', action_key: 'receive', outcome: 'unknown', roster_entry_id: null },
  ],
} as unknown as CoachMatchAnalytics

describe('the story of a rally', () => {
  const stories = rallyStories(match, analytics)
  it('tells in playing order who scored and how', () => {
    expect(stories.map(item => [item.ordinal, item.side, item.kind, item.home, item.away])).toEqual(
      [
        [1, 'home', 'ace', 1, 0],
        [2, 'away', 'serve_error', 1, 1],
        [3, 'home', 'point', 2, 1],
        [4, null, 'unknown', 2, 1],
      ],
    )
    expect(stories[0]).toMatchObject({ player: { jersey: '8' }, seconds: 9, playable: true })
  })
  it('filters by what happened', () => {
    const ids = (filter: Parameters<typeof fitsFilter>[1]) =>
      stories.filter(item => fitsFilter(item, filter)).map(item => item.rallyId)
    expect([ids('all').length, ids('ace'), ids('error'), ids('long')]).toEqual([
      4,
      ['r1'],
      ['r2'],
      [],
    ])
  })
  it('counts points in a row, from three on', () => {
    const run = (text: string) =>
      pointRuns(
        [...text].map((side, index) => ({
          rallyId: String(index),
          side: side === 'h' ? 'home' : side === 'a' ? 'away' : null,
        })) as RallyStory[],
      )
    expect([...run('hhaaaahhh')]).toEqual([
      ['5', 4],
      ['8', 3],
    ])
    expect(run('hh-hh').size).toBe(0)
  })
})

it('tells how a set went as the lead of one team', () => {
  const sides = ['home', 'home', 'away', 'away', 'away', 'away', 'home'] as const
  let [home, away] = [0, 0]
  const stories = sides.map((side, index) => {
    if (side === 'home') home += 1
    else away += 1
    return { rallyId: String(index), side, home, away } as RallyStory
  })
  const flow = setLead(stories)
  expect(flow.steps.map(step => step.lead)).toEqual([1, 2, 1, 0, -1, -2, -1])
  expect(flow.most).toEqual({ home: { at: 1, by: 2 }, away: { at: 5, by: 2 } })
  expect(flow.run).toEqual({ side: 'away', from: 2, to: 5, points: 4 })
  expect(flow.scale).toBe(5)
})

describe('what the system is doing with a rally', () => {
  type Step = NonNullable<RallyStory['work']>['step']
  const at = (step: Step, side: RallyStory['side'] = null, left = '') => {
    const story = {
      side,
      kind: side ? 'point' : 'unknown',
      working: false,
      work: { step, left_s: null, total_s: null },
    } as const
    return [storyHead(story), workNote(story, left)]
  }

  it('waits for the next serve before it says that nobody knows', () => {
    expect(at('serve')).toEqual(['等下一球發球', '下一球由誰發，就是誰得分'])
    expect(at('winner', null, '約 10 秒')).toEqual(['核對誰得分', '約 10 秒'])
    expect(at('set')).toEqual(['還看不出誰得分', '整局打完再核對'])
    expect(storyHead({ side: null, kind: 'unknown', working: false, work: null })).toBe(
      '不知道誰得分',
    )
  })

  it('goes on with a rally whose winner the next serve already told', () => {
    expect(at('analysis', 'home', '約 20 秒')).toEqual(['得分', '正在看怎麼得分的 · 約 20 秒'])
    expect(at('set', 'home')).toEqual(['得分', '暫定，整局打完再核對'])
  })
})
