import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  isLongRally,
  reelSeconds,
  stageLeaders,
  stageMoments,
  stageReel,
  stakeOf,
  type StageMoment,
  stageSheets,
} from './stageHighlights'

function rally(
  ordinal: number,
  winner: 'home' | 'away' | null,
  [home, away]: [number, number],
  setNumber = 1,
  clip = 'completed',
) {
  // Teams change ends after the first set.
  const swapped = setNumber % 2 === 0
  return {
    id: `r${setNumber}-${ordinal}`,
    display_set_number: setNumber,
    display_ordinal: ordinal,
    scoring_team_id: winner,
    left_score_after: swapped ? away : home,
    right_score_after: swapped ? home : away,
    submission: {
      left_team_id: swapped ? 'away' : 'home',
      right_team_id: swapped ? 'home' : 'away',
      contact_count: 4,
      clip: { id: 'clip', status: clip },
    },
  }
}
const match = {
  teams: [
    { id: 'home', name: 'Iran' },
    { id: 'away', name: 'Taipei' },
  ],
  sets: [],
  captures: [],
  rallies: [
    rally(1, 'home', [1, 0], 2),
    rally(2, 'away', [1, 1]),
    rally(1, 'home', [1, 0]),
    rally(3, 'home', [2, 1]),
    rally(4, 'home', [3, 1], 1, 'running'),
    rally(5, null, [3, 1]),
  ],
} as unknown as CoachMatchState['match']

let time = 0
function hit(
  rallyId: string,
  action: string,
  player: string | null,
  team: string | null = null,
  wins = false,
) {
  time += 1
  return {
    id: `${time}`,
    rally_id: rallyId,
    roster_entry_id: player,
    team_id: team,
    action_key: action,
    anchor_time_us: String(time * 1_000_000),
    wins_rally: wins,
  }
}
const analytics = {
  players: [
    { roster_entry_id: 'h1', team_id: 'home', jersey_number: '1', name: 'One' },
    { roster_entry_id: 'a2', team_id: 'away', jersey_number: '2', name: 'Two' },
  ],
  action_events: [
    // The home serve comes back over the net only as a bad reception.
    hit('r1-1', 'serve', 'h1', 'home', true),
    hit('r1-1', 'receive', null),
    // Away wins, but the last attack was from home: an error, nobody's highlight.
    hit('r1-2', 'serve', 'a2'),
    hit('r1-2', 'spike', 'h1'),
    // Eleven touches, decided by a home spike.
    ...Array.from({ length: 9 }, () => hit('r1-3', 'receive', null)),
    hit('r1-3', 'spike', 'h1', 'home', true),
    hit('r1-3', 'hit', null),
    hit('r1-4', 'spike', 'h1', 'home', true),
    // The team is known, the player is not.
    hit('r2-1', 'spike', null, 'home', true),
  ],
} as unknown as CoachMatchAnalytics

describe('stage highlights', () => {
  const moments = stageMoments(match, analytics)

  it('keeps the running score per set for both teams, whatever end they play', () => {
    expect(
      stageSheets(match).map(sheet => sheet.points.map(p => [p.winner, p.home, p.away])),
    ).toEqual([
      [
        ['home', 1, 0],
        ['away', 1, 1],
        ['home', 2, 1],
        ['home', 3, 1],
        [null, 3, 1],
      ],
      [['home', 1, 0]],
    ])
    expect(isLongRally({ contacts: 10 })).toBe(true)
    expect(isLongRally({ contacts: 9 })).toBe(false)
  })

  it('finds the hit that won a rally', () => {
    expect(moments.map(moment => [moment.rallyId, moment.kind, moment.player?.jersey])).toEqual([
      ['r1-1', 'ace', '1'],
      ['r1-2', 'spike_error', undefined],
      ['r1-3', 'spike', '1'],
      ['r1-3', 'long', undefined],
      ['r2-1', 'spike', undefined],
    ])
    for (const moment of moments) {
      expect(moment.from).toBeLessThanOrEqual(moment.at)
      expect(moment.to).toBeGreaterThan(moment.at)
      expect(moment.from).toBeGreaterThanOrEqual(0)
    }
  })

  it('builds reels in playing order up to the best one, also without named hitters', () => {
    const all = { setNumber: null, rosterEntryId: null }
    const ids = (reel: 'best' | 'spikes' | 'aces' | 'long', scope = {}) =>
      stageReel(moments, { reel, ...all, ...scope }).map(moment => moment.rallyId)
    expect(ids('best')).toEqual(['r1-1', 'r2-1', 'r1-3'])
    expect(ids('spikes')).toEqual(['r2-1', 'r1-3'])
    expect(ids('aces')).toEqual(['r1-1'])
    expect(ids('long')).toEqual(['r1-3'])
    expect(ids('best', { setNumber: 2 })).toEqual(['r2-1'])
    expect(ids('best', { rosterEntryId: 'a2' })).toEqual([])
    expect(reelSeconds([])).toBe(0)
  })

  it('counts points by the players who scored them', () => {
    expect(stageLeaders(match, analytics)).toEqual({
      home: [{ id: 'h1', jersey: '1', name: 'One', spikes: 1, blocks: 0, aces: 1, points: 2 }],
      away: [],
    })
  })
})

it('separates a direct service fault from an ace even when a guessed receiver follows', () => {
  const fault = {
    ...hit('r1-2', 'serve', 'h1', 'home', true),
    result_key: 'failure',
    outcome: 'lost',
  }
  const events = [fault, hit('r1-2', 'receive', null, 'away')]
  const input = { ...analytics, action_events: events } as unknown as CoachMatchAnalytics
  const moments = stageMoments(match, input)
  expect(moments).toMatchObject([{ side: 'away', kind: 'serve_error', player: null }])
  const choice = { setNumber: null, rosterEntryId: null }
  expect(stageReel(moments, { ...choice, reel: 'best' })).toEqual([])
  expect(stageReel(moments, { ...choice, reel: 'aces' })).toEqual([])
  expect(stageReel(moments, { ...choice, reel: 'faults' })).toHaveLength(1)
  expect(stageLeaders(match, input)).toEqual({ home: [], away: [] })
})
it('never credits a losing actor, a failed action or an unknown team', () => {
  for (const event of [
    hit('r1-2', 'serve', 'h1', 'home', true),
    hit('r1-2', 'spike', 'h1', 'away', true),
    hit('r1-2', 'spike', null, null, true),
    { ...hit('r1-2', 'spike', 'a2', 'away', true), result_key: 'failure' },
  ]) {
    const found = stageMoments(match, {
      ...analytics,
      action_events: [event],
    } as unknown as CoachMatchAnalytics)
    expect(found.filter(moment => moment.player || ['spike', 'ace'].includes(moment.kind))).toEqual(
      [],
    )
  }
})
it('leaves time for a late attempted save but stops at the media boundary', () => {
  const first = { ...hit('r1-1', 'serve', 'h1', 'home', true), anchor_time_us: '1000000' }
  const last = { ...hit('r1-1', 'receive', 'a2', 'away'), anchor_time_us: '3500000' }
  const sample = {
    ...match,
    rallies: match.rallies.map(r => ({
      ...r,
      submission: { ...r.submission, clip: { ...r.submission.clip!, duration_us: '4200000' } },
    })),
  }
  const input = { ...analytics, action_events: [last, first] } as unknown as CoachMatchAnalytics
  expect(stageMoments(sample, input)[0]).toMatchObject({ kind: 'ace', at: 1, to: 4.2 })
})

const moment = (ordinal: number, part: Partial<StageMoment> = {}): StageMoment => ({
  rallyId: 'r' + ordinal,
  kind: 'spike',
  setNumber: 1,
  ordinal,
  at: 5,
  from: 2.6,
  to: 7,
  contacts: 4,
  side: 'home',
  points: { home: 5, away: 5 },
  player: { id: 'h1', jersey: '1', name: 'One' },
  trackId: 1,
  touched: false,
  ...part,
})
it('ends a reel on its most exciting moment and keeps the others in playing order', () => {
  const moments = [
    moment(1),
    moment(2, { contacts: 9 }),
    moment(3, { kind: 'block', contacts: 6 }),
    moment(4),
  ]
  const choice = { reel: 'best' as const, setNumber: null, rosterEntryId: 'h1' }
  expect(stageReel(moments, choice).map(item => item.ordinal)).toEqual([1, 2, 4, 3])
  expect(stageReel(moments, { ...choice, reel: 'blocks' })).toHaveLength(1)
})

it('never puts an error into the highlights of a player, and keeps it short', () => {
  const events = [
    hit('r1-1', 'set', 'a2', 'away'),
    { ...hit('r1-1', 'spike', 'a2', 'away'), outcome: 'lost', result_key: 'failure' },
  ]
  const input = { ...analytics, action_events: events } as unknown as CoachMatchAnalytics
  const moments = stageMoments(match, input)
  expect(moments).toMatchObject([{ side: 'home', kind: 'spike_error', player: null }])
  expect(moments[0]!.to - moments[0]!.from).toBeLessThan(2.5)
  for (const rosterEntryId of ['a2', 'h1'])
    for (const reel of ['best', 'spikes', 'faults'] as const)
      expect(stageReel(moments, { reel, setNumber: null, rosterEntryId })).toEqual([])
  expect(stageReel(moments, { reel: 'faults', setNumber: null, rosterEntryId: null })).toEqual(
    moments,
  )
})

it('knows what a point was worth in the set', () => {
  expect(stakeOf({ home: 25, away: 23 }, 'home', 1)).toBe('set')
  expect(stakeOf({ home: 25, away: 24 }, 'home', 1)).toBe('lead')
  expect(stakeOf({ home: 13, away: 15 }, 'away', 5)).toBe('set')
  expect(stakeOf({ home: 20, away: 20 }, 'away', 2)).toBe('level')
  expect(stakeOf({ home: 3, away: 3 }, 'away', 2)).toBeNull()
  expect(stakeOf({ home: 20, away: 12 }, 'home', 2)).toBeNull()
})

describe('接發一攻', () => {
  const opening = () => [
    hit('r1-1', 'serve', 'a2', 'away'),
    { ...hit('r1-1', 'receive', 'passer', 'home'), result_key: 'success' },
    hit('r1-1', 'set', null, 'home'),
    hit('r1-1', 'spike', 'h1', 'home', true),
  ]
  const choice = { reel: 'sideout', setNumber: null, rosterEntryId: null } as const
  const momentsFor = (events: unknown[]) =>
    stageMoments(match, {
      ...analytics,
      action_events: events,
    } as CoachMatchAnalytics)
  it('plays the opening serve through the attack and keeps the score with the attacker', () => {
    const events = opening()
    const moments = momentsFor(events)
    const [play] = stageReel(moments, { ...choice, rosterEntryId: 'passer' })
    const spike = stageReel(moments, { ...choice, reel: 'spikes' })[0]!
    expect(play).toMatchObject({ kind: 'spike', at: spike.at, to: spike.to, player: { id: 'h1' } })
    expect(play!.from).toBeLessThan(Number(events[0]!.anchor_time_us) / 1e6)
    expect(play!.from).toBeLessThan(spike.from)
    expect(stageReel(moments, { ...choice, rosterEntryId: 'h1' })).toEqual([])
    expect(stageReel(moments, { ...choice, setNumber: 2 })).toEqual([])
    expect(stageReel(moments, { ...choice, reel: 'best' })).toEqual([spike])
    expect(stageLeaders(match, analytics, moments).home[0]?.points).toBe(1)
  })

  it('skips a failed pass, opposing touch, missing set, lost attack or later counterattack', () => {
    const [serve, pass, set, attack] = opening()
    for (const events of [
      [serve, { ...pass, result_key: 'failure', outcome: 'won' }, set, attack],
      [serve, { ...pass, outcome: 'lost' }, set, attack],
      [serve, { ...pass, result_key: null }, set, attack],
      [serve, pass, { ...set, team_id: 'away' }, attack],
      [serve, pass, attack],
      [serve, pass, set, { ...attack, outcome: 'lost' }],
      [
        serve,
        pass,
        set,
        { ...attack, wins_rally: false },
        hit('r1-1', 'spike', 'h1', 'home', true),
      ],
    ])
      expect(stageReel(momentsFor(events), choice)).toEqual([])
  })
})
