import { describe, expect, it } from 'vitest'
import { pointFocus, pointHero, pointPlays } from './pointPlay'
import type { CoachMatchAnalytics, CoachRally } from '~/lib/coach/coachDomain'
import type { ReplayTouch } from './replayTouches'

const rally = {
  id: 'r',
  scoring_team_id: 'us',
  submission: { left_team_id: 'us', right_team_id: 'them' },
} as CoachRally
type Row = [action: string, team: string | null, at: number, more?: object]
const input = (...rows: Row[]) =>
  ({
    players: [
      { roster_entry_id: 'b', team_id: 'us', jersey_number: '8', name: 'Blocker' },
      { roster_entry_id: 's', team_id: 'them', jersey_number: '3', name: 'Spiker' },
    ],
    action_events: rows.map(([action_key, team_id, at, more], index) => ({
      id: String(index),
      rally_id: 'r',
      action_key,
      team_id,
      roster_entry_id: null,
      track_id: index,
      anchor_time_us: String(at * 1e6),
      outcome: 'unknown',
      result_key: null,
      wins_rally: false,
      ...more,
    })),
  }) as unknown as CoachMatchAnalytics
const kind = (...rows: Row[]) => pointPlays(input(...rows)).resolve(rally).kind

const attack: Row = ['spike', 'them', 5, { outcome: 'lost', result_key: 'failure' }]
const block: Row = ['block', 'us', 5.1, { roster_entry_id: 'b' }]

describe('a point of the block', () => {
  it('is a block of the winners that the attackers could not bring back', () => {
    expect(kind(attack, block)).toBe('block')
    expect(kind(attack, block, ['receive', 'them', 5.4])).toBe('block')
    expect(kind(attack, block, ['hit', 'them', 5.4], ['receive', 'them', 6])).toBe('block')
  })
  it('is not one when the ball went another way', () => {
    // It went on over the block and the winners picked it up.
    expect(kind(attack, block, ['receive', 'us', 5.6])).toBe('spike_error')
    // The attackers had it back and lost it later.
    const again: Row[] = [
      ['receive', 'them', 5.6],
      ['set', 'them', 6.4],
      ['hit', 'them', 7],
    ]
    expect(kind(attack, block, ...again)).toBe('own_error')
    expect(kind(['spike', 'us', 5], block)).toBe('spike')
    expect(kind(attack, ['block', null, 5.1])).toBe('spike_error')
  })
  it('follows the server when it names the hit that won', () => {
    expect(kind(attack, ['block', 'us', 6, { wins_rally: true }])).toBe('block')
    expect(kind(attack, block, ['spike', 'us', 7, { wins_rally: true, outcome: 'won' }])).toBe(
      'spike',
    )
    expect(kind(attack, ['block', 'them', 5.1, { wins_rally: true }])).not.toBe('block')
  })
  it('belongs to the blocker on every picture', () => {
    const analytics = input(attack, block)
    expect(pointHero(analytics, rally)).toMatchObject({
      action: '攔網',
      words: '攔網得分',
      player: { jersey: '8', name: 'Blocker' },
    })
    const touch = (group: string, trackId: number, seconds: number) =>
      ({ group, trackId, seconds, result: null }) as ReplayTouch
    const own = pointFocus(analytics, rally, 'b')!
    expect(own(touch('block', 1, 5.1))).toBe(true)
    expect(own(touch('attack', 0, 5))).toBe(false)
    expect(pointFocus(analytics, rally, 's')).toBeNull()
  })
})

it('credits an attack or a serve that was touched and lost', () => {
  const own: Row = ['spike', 'us', 5]
  expect(kind(own, ['receive', 'them', 5.4], ['hit', 'them', 6])).toBe('spike')
  expect(kind(own, ['receive', 'them', 5.4], ['set', 'them', 6.4])).toBe('spike')
  // They had three touches of their own and lost it themselves.
  expect(kind(own, ['receive', 'them', 5.4], ['set', 'them', 6], ['hit', 'them', 7])).toBe(
    'own_error',
  )
  // Off the block and back to where it came from.
  expect(kind(own, ['block', 'them', 5.1], ['receive', 'us', 5.5])).toBe('spike')
  const serve: Row = ['serve', 'us', 1]
  const lost: Row = ['receive', 'them', 1.8, { outcome: 'lost', result_key: 'failure' }]
  expect(kind(serve, ['receive', 'them', 1.8])).toBe('ace')
  expect(kind(serve, lost, ['receive', 'them', 2.5])).toBe('ace')
  expect(kind(serve, ['receive', 'them', 1.8], ['set', 'them', 2.5])).toBe('own_error')
})

it('knows that nobody touches their own serve or attack again when it got over the net', () => {
  expect(kind(['serve', 'them', 1], ['receive', 'them', 1.8])).toBe('serve_error')
  expect(kind(['spike', 'them', 5], ['receive', 'them', 5.4])).toBe('spike_error')
})

it('tells a ball put over the net from one that the others hit out', () => {
  const set = (x: number): Row => [
    'set',
    'us',
    5,
    { court_side: 'left', ball_3d: { lands: { x } } },
  ]
  expect(kind(['receive', 'us', 4], set(0.8))).toBe('spike')
  expect(pointHero(input(['receive', 'us', 4], set(0.8)), rally)!.words).toBe('過網得分')
  expect(kind(['spike', 'them', 3], ['receive', 'us', 4], set(0.2))).toBe('spike_error')
  expect(kind(['set', 'them', 3], ['receive', 'us', 4])).toBe('own_error')
  expect(kind()).toBe('point')
})

it('gives an error to the other team, without a hero or a highlight', () => {
  const serve = input(['serve', 'them', 1, { outcome: 'lost', roster_entry_id: 's' }])
  expect(pointHero(serve, rally)).toEqual({
    kind: 'serve_error',
    action: null,
    words: '對手發球失誤',
    player: null,
  })
  expect(pointFocus(serve, rally)).toBeNull()
  expect(pointHero(input(attack), rally)).toMatchObject({ words: '對手殺球失誤', player: null })
  expect(pointHero(serve, { ...rally, scoring_team_id: null } as CoachRally)).toBeNull()
})

it('says what happened when the ball was seen to come down', () => {
  const down = (x: number, y: number) => ({
    ball_3d: { height_m: 0.4, speed_mps: null, court: { x, y } },
  })
  const words = (...rows: Row[]) => pointHero(input(...rows), rally)!.words
  const own: Row = ['spike', 'us', 5]
  expect(words(own, ['block', 'them', 5.1], ['hit', null, 6, down(0.7, -0.2)])).toBe('打手出界得分')
  expect(words(own, ['block', 'them', 5.1], ['hit', null, 6, down(0.7, 0.4)])).toBe('打穿攔網得分')
  expect(words(own, ['hit', null, 6, down(0.7, 0.4)])).toBe('殺球得分')
  expect(words(attack, ['hit', null, 6, down(1.2, 0.4)])).toBe('對手殺球出界')
  const lands = (x: number, y: number) => ({
    ball_3d: { height_m: 2.9, speed_mps: null, lands: { x, y } },
  })
  expect(words(own, ['block', 'them', 5.1, lands(0.7, -0.2)])).toBe('打手出界得分')
  expect(words(['spike', 'them', 5, { outcome: 'lost', ...lands(1.2, 0.4) }])).toBe('對手殺球出界')
  expect(words(own, ['receive', 'them', 5.6, lands(1.2, 0.4)])).toBe('殺球得分')
  // It fell inside and only bounced out.
  const bounce = {
    ball_3d: {
      height_m: 0.1,
      speed_mps: null,
      court: { x: 0.3, y: 0.7 },
      lands: { x: 0.25, y: 1.2 },
    },
  }
  expect(words(own, ['block', 'them', 5.1], ['hit', 'them', 5.5, bounce])).toBe('打穿攔網得分')
  // Close to the line nobody can tell from this.
  expect(words(attack, ['hit', null, 6, down(1.01, 0.4)])).toBe('對手殺球失誤')
})
