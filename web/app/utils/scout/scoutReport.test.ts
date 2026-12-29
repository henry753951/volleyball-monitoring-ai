import { expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import type { MatchHit } from '../coach/playerBoard'
import type { PlayKind } from '../replay/pointPlay'
import {
  hitFilm,
  hitsOf,
  landingSpots,
  NO_SET,
  OUTSIDE,
  playerPairs,
  reportFigure,
  reportFigureKeys,
  reportVerdict,
  spotsIn,
  UNKNOWN_PARTNER,
} from './scoutReport'
import { scoutingRows, type ScoutNote } from './scouting'

const hit = (id: string, action: string, outcome: MatchHit['outcome'], more = {}) =>
  ({
    id,
    rally_id: 'r-' + id,
    set_number: 1,
    rally_ordinal: 1,
    anchor_time_us: '2000000',
    action_key: action,
    outcome,
    route_end: null,
    court_side: 'left',
    ...more,
  }) as unknown as MatchHit
const many = (prefix: string, count: number, action: string, outcome: MatchHit['outcome']) =>
  Array.from({ length: count }, (_, index) => hit(prefix + index, action, outcome))

it('counts points and errors only from the hit that ended the rally', () => {
  const hits = [
    hit('kill', 'spike', 'won'),
    hit('played-on', 'spike', 'won'),
    hit('out', 'spike', 'lost'),
    hit('dug', 'spike', 'lost'),
    hit('net', 'serve', 'lost'),
  ]
  const endings = new Map<string, PlayKind>([
    ['kill', 'spike'],
    ['out', 'spike_error'],
    ['net', 'serve_error'],
  ])
  expect(hitsOf(hits, 'points', endings).map(item => item.id)).toEqual(['kill'])
  expect(hitsOf(hits, 'errors', endings).map(item => item.id)).toEqual(['out', 'net'])
  expect(reportFigure(hits, 'errors', endings)).toMatchObject({
    value: '2',
    unit: '分',
    parts: [
      { label: '殺球', count: 1 },
      { label: '發球', count: 1 },
    ],
  })
  expect(hitFilm(hits[0]!, '殺球', endings, null)).toMatchObject({
    head: '殺球得分',
    at: 2,
    until: null,
  })
  expect(hitFilm(hits[3]!, '殺球', endings, null)).toMatchObject({
    head: '殺球失敗',
    until: 5.5,
    fault: true,
  })
})

it('shows a rate from three decided hits on and leaves undecided ones out of it', () => {
  const few = [...many('a', 1, 'spike', 'won'), ...many('b', 1, 'spike', 'lost')]
  expect(reportFigure(few, 'spike', new Map())).toMatchObject({ value: '2', unit: '球' })
  const enough = [...few, ...many('c', 1, 'spike', 'won'), ...many('d', 5, 'spike', 'unknown')]
  expect(reportFigure(enough, 'spike', new Map())).toMatchObject({
    value: '67',
    unit: '%',
    count: 8,
  })
})

it('chooses at most four figures and serves only when little else is there', () => {
  const hits = [
    ...many('s', 9, 'spike', 'won'),
    ...many('r', 8, 'receive', 'won'),
    ...many('v', 12, 'serve', 'won'),
    ...many('b', 1, 'block', 'won'),
  ]
  const endings = new Map<string, PlayKind>([
    ['s0', 'spike'],
    ['v0', 'serve_error'],
  ])
  expect(reportFigureKeys(hits, endings)).toEqual(['points', 'spike', 'receive', 'errors'])
  expect(reportFigureKeys(many('r', 8, 'receive', 'won'), new Map())).toEqual(['receive', 'all'])
})

it('says in one sentence each what is good and what costs points', () => {
  const passer = [...many('a', 8, 'receive', 'won'), ...many('b', 9, 'receive', 'lost')]
  expect(reportVerdict(passer, new Map())).toEqual({
    good: null,
    bad: { key: 'receive', text: '接球失敗 9 次，成功 8 次' },
  })
  const scorer = [...many('k', 5, 'spike', 'won'), ...many('e', 2, 'serve', 'lost')]
  const endings = new Map<string, PlayKind>([
    ...[0, 1, 2, 3, 4].map(index => ['k' + index, 'spike'] as const),
    ['e0', 'serve_error'],
    ['e1', 'serve_error'],
  ])
  expect(reportVerdict(scorer, endings, { best: true })).toEqual({
    good: { key: 'points', text: '拿下 5 分，全隊最多' },
    bad: { key: 'errors', text: '發球失誤送出 2 分' },
  })
  expect(reportVerdict([], new Map())).toEqual({ good: null, bad: null })
  const setter = many('s', 20, 'set', 'unknown')
  expect(
    reportVerdict(setter, new Map(), { afterSet: { total: 9, won: 6, lost: 3, rate: 67 } }).good,
  ).toEqual({ key: 'set', text: '舉球後，攻擊成功 6 次，失敗 3 次' })
})

it('puts both ends of the court together and keeps balls outside apart', () => {
  const spots = landingSpots(
    [
      hit('deep', 'spike', 'won', { route_end: { x: 0.95, y: 0.1 } }),
      hit('turned', 'spike', 'won', { route_end: { x: 0.05, y: 0.9 }, court_side: 'right' }),
      hit('out', 'spike', 'lost', { route_end: { x: 1.1, y: 0.5 } }),
      hit('own-side', 'spike', 'lost', { route_end: { x: 0.3, y: 0.5 } }),
    ],
    new Map([['deep', 'spike']]),
  )
  expect(spots).toHaveLength(3)
  expect([...spotsIn(spots, '2-0')]).toEqual(['deep', 'turned'])
  expect([...spotsIn(spots, OUTSIDE)]).toEqual(['out'])
})

function pairsOf(playerId: string) {
  const plays: ScoutNote[] = [
    { receiverId: 'a', setterId: 'b', attackerId: 'c' },
    { receiverId: 'a', setterId: 'c', attackerId: 'a' },
    { receiverId: 'c', setterId: 'a', targetId: 'b', attackerId: 'c' },
    { receiverId: 'b', setterId: 'c', attackerId: 'a' },
    { receiverId: 'c', hasSet: false, attackerId: 'a' },
    { receiverId: 'c', setterId: 'b', targetId: 'a', attackerId: 'c' },
    { receiverId: 'b', setterId: null, hasSet: true, attackerId: 'a' },
  ]
  const analytics = {
    match: { id: 'm' },
    teams: [],
    players: ['a', 'b', 'c'].map(id => ({ roster_entry_id: id, team_id: 't' })),
    rallies: plays.map((_, i) => ({ id: 'r' + i, set_number: 1, ordinal: i + 1 })),
  } as unknown as CoachMatchAnalytics
  const rows = scoutingRows(
    analytics,
    Object.fromEntries(plays.map((note, i) => ['r' + i, { ...note, teamId: 't' }])),
  )
  for (const row of rows) row.attackId = 'hit-' + row.rallyId
  return playerPairs(rows, playerId, id => (id === 'hit-r1' ? 'won' : 'lost'))
}
it('tells who sets to a player apart from whom the player sets', () => {
  const groups = pairsOf('a')
  const from = groups.find(group => group.role === 'from')!
  expect(from.total).toBe(4)
  expect(from.known.map(pair => [pair.partner, pair.rows.map(row => row.rallyId)])).toEqual([
    ['c', ['r1', 'r3']],
  ])
  expect(from.known[0]).toMatchObject({ won: 1, lost: 1 })
  expect(new Set(from.rest.map(pair => pair.partner))).toEqual(new Set([NO_SET, UNKNOWN_PARTNER]))
  expect(groups.find(group => group.role === 'to')!.known[0]!.partner).toBe('b')
  expect(groups.find(group => group.role === 'after')!.total).toBe(2)
})
it('keeps a set that was meant for a player but hit by another one apart', () => {
  const meant = pairsOf('a').find(group => group.role === 'meant')!
  expect(meant.known.map(pair => pair.partner)).toEqual(['b'])
  expect(meant.known[0]!.rows.map(row => row.rallyId)).toEqual(['r5'])
  expect(pairsOf('unknown')).toEqual([])
})
