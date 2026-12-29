import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import {
  byRally,
  hitKindOrder,
  hitLabels,
  hitsLine,
  hitsOfTrack,
  isNearCourt,
  knownHitsLine,
  landingZones,
  shareOf,
  tallyByPlayer,
  tallyHits,
  tallyLine,
  toPlayerActionEvent,
  trackedPeople,
  type MatchHit,
} from './playerBoard'

const hit = (id: string, patch: Partial<MatchHit> = {}): MatchHit => ({
  id,
  rally_id: 'rally-1',
  set_number: 1,
  rally_ordinal: 1,
  analysis_run_id: 'run-1',
  track_id: 4,
  roster_entry_id: null,
  team_id: 'home',
  anchor_time_us: '1000000',
  action_key: 'spike',
  action_label: 'spike',
  action_confidence: null,
  result_key: null,
  route_start: null,
  route_end: null,
  court_side: 'left',
  outcome: 'unknown',
  ...patch,
})
const track = (track_id: number) =>
  ({
    analysis_run_id: 'run-1',
    track_id,
    rally_id: track_id === 7 ? 'rally-9' : 'rally-1',
    rally_ordinal: track_id === 7 ? 9 : 1,
    team_id: null,
    roster_entry_id: null,
  }) as unknown as CoachMatchAnalytics['tracks'][number]

describe('player board', () => {
  it('counts hits, rallies and kinds, blocks included', () => {
    const events = [
      hit('a', { roster_entry_id: 'p1' }),
      hit('b', { roster_entry_id: 'p1', action_key: 'block', rally_id: 'rally-2' }),
      hit('c', { roster_entry_id: 'p2', action_key: 'serve' }),
      hit('d'),
    ]
    const tally = tallyByPlayer(events)
    expect(tally.get('p1')).toEqual({ total: 2, rallies: 2, counts: { spike: 1, block: 1 } })
    expect(tallyLine(tally.get('p1')!)).toBe('殺 1 · 攔 1')
    expect(tally.size).toBe(2)
    expect(tallyLine(tallyHits([]))).toBe('')
  })

  it('puts unknown kinds last', () => {
    expect(
      ['new_kind', 'spike', 'serve'].toSorted((a, b) => hitKindOrder(a) - hitKindOrder(b)),
    ).toEqual(['serve', 'spike', 'new_kind'])
  })

  it('lists the people who touched the ball by rally, and keeps the named ones within reach', () => {
    const { named, unnamed } = trackedPeople(
      [
        hit('late', { rally_ordinal: 9, rally_id: 'rally-9', track_id: 7 }),
        hit('a', { track_id: 5, anchor_time_us: '3000000' }),
        // The name at one hit is not the name of the person in the picture.
        hit('b', { roster_entry_id: 'p1', team_id: 'away', anchor_time_us: '1000000' }),
        hit('c', { action_key: 'set', anchor_time_us: '2000000' }),
        hit('named', { track_id: 6, roster_entry_id: 'p1' }),
        hit('no person', { track_id: null }),
        hit('not in the list', { track_id: 99 }),
      ],
      [
        { ...track(4), team_id: 'home' },
        track(5),
        { ...track(6), roster_entry_id: 'p1' },
        track(7),
        track(8),
      ],
    )
    expect(unnamed.map(person => [person.key, person.ordinal, person.hits.length])).toEqual([
      ['run-1:4', 1, 2],
      ['run-1:5', 1, 1],
      ['run-1:7', 9, 1],
    ])
    expect(unnamed[0]!.teamId).toBe('home')
    expect(named.map(person => person.key)).toEqual(['run-1:6'])
    expect(byRally(unnamed).map(group => group.people.length)).toEqual([2, 1])
  })

  it('lists everyone of a rally when a hit gets another player', () => {
    const { unnamed } = trackedPeople(
      [hit('a', { track_id: 5, roster_entry_id: 'p1' })],
      [track(4), track(5)],
      { everyone: true },
    )
    expect(unnamed.map(person => [person.key, person.hits.length])).toEqual([
      ['run-1:5', 1],
      ['run-1:4', 0],
    ])
  })

  it('names a receive after the ball before it, as the replay does', () => {
    const events = [
      hit('c', { action_key: 'spike', anchor_time_us: '3' }),
      hit('a', { action_key: 'serve', anchor_time_us: '1' }),
      hit('b', { action_key: 'receive', anchor_time_us: '2' }),
      hit('d', { action_key: 'receive', anchor_time_us: '4' }),
      hit('e', { action_key: 'receive', anchor_time_us: '5' }),
      hit('other', { action_key: 'receive', anchor_time_us: '3', rally_id: 'rally-2' }),
    ]
    const labels = hitLabels(events)
    expect(['a', 'b', 'c', 'd', 'e', 'other'].map(id => labels.get(id))).toEqual([
      '發球',
      '接發',
      '殺球',
      '接殺',
      '接球',
      '接球',
    ])
    expect(toPlayerActionEvent(events[2]!, labels).actionLabel).toBe('接發')
    expect(hitsLine([events[4]!, events[5]!, events[1]!], labels)).toBe('接球 ×2、發球')
  })

  it('never says that somebody who hit the ball did nothing', () => {
    expect([shareOf(1, 400), shareOf(0, 400), shareOf(1, 3), shareOf(0, 0)]).toEqual([
      '<1%',
      '0%',
      '33%',
      '–',
    ])
    expect(knownHitsLine([hit('a'), hit('b', { roster_entry_id: 'p1' })])).toBe(
      '2 球中，1 球知道是誰打的',
    )
    expect(knownHitsLine([hit('b', { roster_entry_id: 'p1' })])).toBeNull()
  })

  it('finds the hits of one person', () => {
    expect(hitsOfTrack([hit('a'), hit('b', { track_id: 5 })], 'run-1:4').map(e => e.id)).toEqual([
      'a',
    ])
  })

  it('names a hit without a kind in Chinese', () => {
    expect(toPlayerActionEvent(hit('a', { action_key: 'hit' })).actionLabel).toBe('擊球')
  })

  it('keeps balls outside the lines but not positions outside the hall', () => {
    expect(isNearCourt({ x: -0.06, y: 1.2 })).toBe(true)
    expect(isNearCourt({ x: -48.5, y: 518 })).toBe(false)
    expect(isNearCourt(null)).toBe(false)
  })

  it('counts landings per zone and leaves out balls that land outside', () => {
    const zones = landingZones([
      { x: 0.99, y: 0.99 },
      { x: 1, y: 1 },
      { x: 0.01, y: 0.01 },
      { x: 1.05, y: 0.5 },
    ])
    expect(zones).toEqual([
      { column: 5, row: 2, count: 2, weight: 1 },
      { column: 0, row: 0, count: 1, weight: 0.5 },
    ])
  })
})
