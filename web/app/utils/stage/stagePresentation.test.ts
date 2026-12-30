import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { DEFAULT_COLORS, parseStageCue } from '~/lib/stage/stageLink'
import {
  audienceRows,
  eventSpeedKmh,
  listedMatchSets,
  playableRallies,
  stagePlayer,
  stageScore,
  stageSets,
  stageTeamRows,
  liveCaptureId,
  newestRally,
  leadingSide,
  rowShare,
} from './stagePresentation'

const HOME = { id: 'home', name: 'Iran', shortName: 'IRI' }
const AWAY = { id: 'away', name: 'Taipei', shortName: 'TPE' }

function set(number: number, left: number, right: number, leftTeam = 'home', status = 'finished') {
  return {
    id: `set-${number}`,
    set_number: number,
    status,
    left_score: left,
    right_score: right,
    winning_team_id: null,
    side_assignment: {
      id: 'side',
      left_team_id: leftTeam,
      right_team_id: leftTeam === 'home' ? 'away' : 'home',
    },
  }
}
function rally(
  setNumber: number,
  ordinal: number,
  left: number,
  right: number,
  leftTeam = 'home',
  won = 'away',
) {
  return {
    scoring_team_id: won,
    id: `rally-${setNumber}-${ordinal}`,
    display_set_number: setNumber,
    display_ordinal: ordinal,
    left_score_after: left,
    right_score_after: right,
    submission: { left_team_id: leftTeam, clip: { id: 'clip', status: 'completed' } },
  }
}
const match = {
  id: 'match',
  title: 'Iran vs Taipei',
  teams: [HOME, AWAY],
  sets: [set(1, 25, 15), set(2, 21, 25, 'away'), set(3, 25, 17, 'home', 'live')],
  captures: [],
  drafts: [],
  rallies: [rally(2, 2, 1, 1, 'away', 'home'), rally(2, 1, 1, 0, 'away'), rally(1, 1, 0, 1)],
} as unknown as CoachMatchState['match']

function event(actor: string, action: string, outcome: string, speed: number | null, x = 0.4) {
  return {
    id: `${actor}-${action}-${outcome}`,
    rally_id: 'rally-1-1',
    roster_entry_id: actor,
    anchor_time_us: '2500000',
    action_key: action,
    outcome,
    ball_3d: { height_m: 2.8, speed_mps: speed },
    route_start: { x, y: 0.5 },
    route_end: { x: 0.8, y: 0.2 },
  }
}
const analytics = {
  players: [
    { roster_entry_id: 'p1', team_id: 'home', jersey_number: '1', position: 'S', name: 'One' },
    { roster_entry_id: 'p2', team_id: 'away', jersey_number: '2', position: 'OH', name: 'Two' },
  ],
  action_events: [
    event('p1', 'spike', 'won', 20),
    event('p1', 'spike', 'lost', 90, -48),
    event('p1', 'serve', 'won', 22),
    event('p2', 'spike', 'lost', null),
  ],
} as unknown as CoachMatchAnalytics

describe('stage presentation', () => {
  it('keeps teams on one side of the screen when they change ends', () => {
    expect(stageSets(match)).toEqual([
      { number: 1, home: 25, away: 15, winner: 'home' },
      { number: 2, home: 25, away: 21, winner: 'home' },
      { number: 3, home: 25, away: 17, winner: 'home' },
    ])
    expect(stageScore(match, null)).toMatchObject({
      setNumber: 3,
      home: { sets: 3 },
      away: { sets: 0 },
    })
  })

  it('reads the same results from the match list', () => {
    const listed = match.sets.map(item => ({
      id: item.id,
      setNumber: item.set_number,
      status: item.status,
      leftScore: item.left_score,
      rightScore: item.right_score,
      winningTeamId: null,
      sideAssignments: [
        {
          id: 'side',
          effectiveFromRallyOrdinal: 1,
          effectiveToRallyOrdinal: null,
          leftTeamId: item.side_assignment!.left_team_id,
          rightTeamId: item.side_assignment!.right_team_id,
        },
      ],
    }))
    expect(listedMatchSets({ teams: match.teams, sets: listed })).toEqual(stageSets(match))
  })

  it('shows a rally with the score before and after its point', () => {
    const rallies = playableRallies(match)
    expect(rallies.map(item => item.id)).toEqual(['rally-1-1', 'rally-2-1', 'rally-2-2'])
    const last = rallies[2]!
    expect(stageScore(match, last, false)).toMatchObject({
      setNumber: 2,
      home: { points: 0, sets: 1 },
      away: { points: 1, sets: 0 },
    })
    expect(stageScore(match, last)).toMatchObject({ home: { points: 1 }, away: { points: 1 } })
    expect(stageScore(match, rallies[1]!, false)).toMatchObject({
      home: { points: 0 },
      away: { points: 0 },
    })
  })

  it('takes the score before a rally from the rally itself, whatever is missing in front of it', () => {
    // The point before it has no clip, and one between them was never recorded.
    const late = { ...rally(2, 5, 9, 8, 'away', 'away'), id: 'late' }
    const first = { ...rally(2, 1, 8, 7, 'away', 'away'), submission: { clip: null } }
    const now = { ...match, rallies: [first, late] } as unknown as CoachMatchState['match']
    expect(stageScore(now, now.rallies[1]!, false)).toMatchObject({
      home: { points: 8 },
      away: { points: 8 },
    })
    const unknown = { ...late, scoring_team_id: null } as never
    expect(stageScore(now, unknown, false)).toMatchObject({
      home: { points: 8 },
      away: { points: 9 },
    })
  })

  it('sums up a player and leaves out impossible measurements', () => {
    expect(stagePlayer(analytics, 'p1', match)?.highlight).toBeNull()
    const scored = {
      ...match,
      rallies: match.rallies.map(r => ({ ...r, scoring_team_id: 'home' })),
    }
    const marked = {
      ...analytics,
      action_events: analytics.action_events!.map((e, i) => ({ ...e, wins_rally: i === 0 })),
    }
    const card = stagePlayer(marked, 'p1', scored)
    expect(stagePlayer(marked, 'p2', scored)?.highlight).toBeNull()
    expect(card).toMatchObject({
      total: 3,
      spikes: 2,
      serves: 1,
      spikeRate: 0.5,
      topServeKmh: 79,
      highlight: { rallyId: 'rally-1-1', atSeconds: 2.5, along: 0.4 },
    })
    expect(card?.routes).toHaveLength(1)
    expect(stagePlayer(analytics, 'nobody')).toBeNull()
    expect(eventSpeedKmh({ ball_3d: { height_m: null, speed_mps: 90 } })).toBeNull()
    expect(eventSpeedKmh({})).toBeNull()
  })

  it('gives an audience only what the score and the last hits say', () => {
    const [home, away] = match.teams
    const order = [home, home, home, away, home].map((team, index) => ({
      ...match.rallies[0]!,
      id: `p${index}`,
      display_set_number: 1,
      display_ordinal: index + 1,
      scoring_team_id: team!.id,
    }))
    const rows = audienceRows({ ...match, rallies: order }, analytics)
    // Home served four times and lost once; away served once and lost it.
    expect(rows.find(row => row.label === '接發球得分率')).toMatchObject({
      home: 100,
      away: 33,
      unit: '%',
    })
    // The lines below the first add up to it.
    const sum = (side: 'home' | 'away') =>
      rows
        .slice(1, 5)
        .reduce((all, row) => all + (/得分$|其他$/.test(row.label) ? row[side] : 0), 0)
    expect(sum('home')).toBeGreaterThanOrEqual(75)
    expect(rows.find(row => row.label === '總得分')).toMatchObject({ home: 75, away: 53 })
    expect(rows.find(row => row.label === '最多連續得分')).toMatchObject({ home: 3, away: 1 })
  })

  it('knows the newest rally in a list that starts with it', () => {
    const at = (set: number, ordinal: number) =>
      ({ id: `${set}-${ordinal}`, display_set_number: set, display_ordinal: ordinal }) as never
    const list = { ...match, rallies: [at(2, 3), at(2, 2), at(1, 40), at(1, 1)] }
    expect(newestRally(list)?.id).toBe('2-3')
    expect(newestRally({ ...match, rallies: [] })).toBeNull()
  })

  it('compares the teams and drops rows without data', () => {
    const rows = stageTeamRows(match, analytics)
    expect(rows.find(row => row.label === '總得分')).toMatchObject({ home: 75, away: 53 })
    expect(rows.find(row => row.label === '殺球成功率')).toMatchObject({ home: 50, away: 0 })
    expect(rows.some(row => row.label === '發球失誤')).toBe(false)
  })
})

describe('live match', () => {
  const capture = (status: string, source_kind: string) =>
    ({ ...match, captures: [{ id: 'c', status, source_kind }] }) as unknown as typeof match

  it('is on air only with a live source, not while a file is imported', () => {
    expect(liveCaptureId(capture('live', 'rtmp'))).toBe('c')
    expect(liveCaptureId(capture('LIVE', 'youtube_live'))).toBe('c')
    expect(liveCaptureId(capture('live', 'local_mp4'))).toBeNull()
    expect(liveCaptureId(capture('finished', 'rtmp'))).toBeNull()
  })

  it('calls the side with fewer errors the better one', () => {
    const row = { label: '', home: 14, away: 2 }
    expect(leadingSide(row)).toBe('home')
    expect(leadingSide({ ...row, fewerIsBetter: true })).toBe('away')
    expect(leadingSide({ ...row, home: 2 })).toBeNull()
  })

  it('fills a bar by the percentage, or by comparison for a count', () => {
    const row = { label: '', home: 60, away: 30 }
    expect(rowShare(row, 'home')).toBe(1)
    expect(rowShare(row, 'away')).toBe(0.5)
    expect(rowShare({ ...row, unit: '%' }, 'home')).toBe(0.6)
    expect(rowShare({ ...row, home: 0, away: 0 }, 'home')).toBe(0)
  })
})

describe('stage cue', () => {
  it('accepts complete cues only', () => {
    expect(parseStageCue({ id: '1', scene: { kind: 'live' } })).toMatchObject({
      id: '1',
      sceneId: '1',
      scene: { kind: 'live' },
      scorebug: true,
      automatic: false,
      score: null,
      colors: DEFAULT_COLORS,
    })
    expect(parseStageCue({ id: '2', sceneId: '1', scene: { kind: 'live' } })?.sceneId).toBe('1')
    expect(parseStageCue({ id: '1', scene: { kind: 'player' } })).toBeNull()
    expect(parseStageCue({ id: '1', scene: { kind: 'other' } })).toBeNull()
    expect(parseStageCue(null)).toBeNull()
  })

  it('checks reels, set numbers and team colours', () => {
    const reel = { kind: 'reel', reel: 'spikes', setNumber: 2, rosterEntryId: null }
    expect(parseStageCue({ id: '1', scene: reel })?.scene).toEqual(reel)
    expect(parseStageCue({ id: '1', scene: { ...reel, reel: 'other' } })).toBeNull()
    expect(parseStageCue({ id: '1', scene: { ...reel, rosterEntryId: 4 } })).toBeNull()
    expect(parseStageCue({ id: '1', scene: { kind: 'flow', setNumber: '2' } })).toBeNull()
    const colors = { home: '#112233', away: 'url(x)' }
    expect(parseStageCue({ id: '1', scene: { kind: 'live' }, colors })?.colors).toEqual({
      home: '#112233',
      away: DEFAULT_COLORS.away,
    })
  })
})
