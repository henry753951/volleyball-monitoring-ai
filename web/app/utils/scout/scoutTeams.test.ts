import { expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { lineKey, matchOfSet, scorerFilm, teamFilms, teamStrengths } from './scoutTeams'
import { stageTeamRows } from '../stage/stagePresentation'

const rally = (id: string, set: number, winner: string) => ({
  id,
  display_set_number: set,
  display_ordinal: 1,
  scoring_team_id: winner,
  left_score_after: 1,
  right_score_after: 0,
  submission: { left_team_id: 'h', right_team_id: 'a', contact_count: 1, clip: null },
})
const match = {
  id: 'm',
  teams: [
    { id: 'h', name: 'Home' },
    { id: 'a', name: 'Away' },
  ],
  sets: [1, 2].map(number => ({
    set_number: number,
    status: 'finished',
    left_score: 25,
    right_score: 20,
    winning_team_id: 'h',
    side_assignment: null,
  })),
  rallies: [rally('r1', 1, 'h'), rally('r2', 1, 'h'), rally('r3', 2, 'a')],
} as unknown as CoachMatchState['match']
const hit = (id: string, rallyId: string, set: number, team: string, more = {}) => ({
  id,
  rally_id: rallyId,
  set_number: set,
  rally_ordinal: 1,
  team_id: team,
  roster_entry_id: team + '1',
  action_key: 'spike',
  anchor_time_us: '3000000',
  outcome: 'won',
  wins_rally: true,
  ...more,
})
const analytics = {
  match: { id: 'm' },
  players: ['h', 'a'].map(team => ({
    roster_entry_id: team + '1',
    team_id: team,
    jersey_number: '7',
    name: team,
  })),
  action_events: [
    hit('kill', 'r1', 1, 'h'),
    hit('fault', 'r2', 1, 'a', { action_key: 'serve', outcome: 'lost', wins_rally: false }),
    hit('other', 'r3', 2, 'a'),
  ],
} as unknown as CoachMatchAnalytics

it('opens exactly the balls that a figure was counted from', () => {
  const balls = teamFilms(match, analytics)
  const ids = (key: string, side: 'home' | 'away') => balls(key, side).balls.map(ball => ball.id)
  expect(ids('kill', 'home')).toEqual(['kill'])
  expect(ids('total', 'home')).toEqual(['kill', 'fault'])
  expect(ids('given', 'home')).toEqual(['fault'])
  expect(ids('fault', 'away')).toEqual(['fault'])
  expect(ids('spike', 'away')).toEqual(['other'])
  expect(scorerFilm(match, analytics, 'h1').map(ball => ball.head)).toEqual(['殺球得分'])
  for (const row of stageTeamRows(match, analytics).filter(item => item.unit === undefined)) {
    const key = lineKey(row)!
    if (key === 'total') continue
    expect(ids(key, 'home')).toHaveLength(row.home)
    expect(ids(key, 'away')).toHaveLength(row.away)
  }
})
it('narrows everything to one set', () => {
  const one = matchOfSet(match, analytics, 2)
  expect(one.match.rallies.map(item => item.id)).toEqual(['r3'])
  expect(one.match.sets).toHaveLength(1)
  expect(one.analytics.action_events!.map(item => item.id)).toEqual(['other'])
  expect(matchOfSet(match, analytics, null).match).toBe(match)
})
it('names only clear advantages, the clearest first', () => {
  expect(
    teamStrengths([
      { label: '總得分', home: 75, away: 53 },
      { label: '殺球得分', home: 43, away: 17 },
      { label: '攔網得分', home: 2, away: 3 },
      { label: '接球成功率', home: 58, away: 56, unit: '%' },
      { label: '發球失誤', home: 14, away: 2, fewerIsBetter: true },
    ]),
  ).toEqual({ home: ['殺球得分多'], away: ['發球失誤少'] })
})
