import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { DEFAULT_CUE, parseStageAir, parseStageCue, parseStageScene } from '~/lib/stage/stageLink'
import type { ScoutRow } from '../scout/scouting'
import {
  attackersScene,
  attackersView,
  connectionsScene,
  connectionsView,
  distributionScene,
  distributionView,
  validAttackers,
  validConnections,
  validDistribution,
  placesOf,
  settersOf,
} from './stageDistribution'

const match = {
  id: 'match',
  teams: [
    { id: 'home', name: '臺北' },
    { id: 'away', name: '伊朗' },
  ],
} as CoachMatchState['match']
const analytics = {
  match: { id: 'match' },
  players: ['a', 'b', 'c', 'd', 'e', 'f', 'x', 'y'].map((id, i) => ({
    roster_entry_id: id,
    team_id: i < 6 ? 'home' : 'away',
    name: 'Player ' + i,
    jersey_number: String(i + 1),
  })),
} as CoachMatchAnalytics
function set(
  targetId: string | null = 'b',
  manual = true,
  patch: Partial<ScoutRow> = {},
): ScoutRow {
  return {
    matchId: match.id,
    teamId: 'home',
    hasSet: true,
    setterId: 'a',
    targetId,
    attackerId: 'c',
    sources: { setterId: 'manual', targetId: manual ? 'manual' : 'machine' },
    notes: '教練私有提醒',
    ...patch,
  } as ScoutRow
}
const scene = distributionScene(match, analytics, [set(), set('b', false), set(null)])!
describe('stage distribution', () => {
  it('counts the actual setter and target, with explicit unknown and inferred totals', () => {
    expect(scene.home).toMatchObject({
      total: 3,
      known: 2,
      manual: 1,
      first: { setter: 'a', target: 'b', count: 2, manual: 1 },
    })
    expect(scene.away).toBeNull()
    const encoded = JSON.stringify(scene)
    expect(encoded).not.toContain('提醒')
    expect(encoded).not.toContain('rally')
    expect(encoded).not.toContain('Player')
    expect(encoded).not.toContain('[')
    expect(parseStageCue({ ...DEFAULT_CUE, scene })?.scene).toEqual(scene)
    expect(parseStageAir({ sceneId: 'live', scene })?.scene).toEqual(scene)
  })
  it('keeps the full denominator while limiting what goes on the board', () => {
    const data = distributionScene(match, analytics, [
      ...['b', 'c', 'd', 'e', 'f'].map(id => set(id)),
      set('f', false),
      set(null),
      set('x'),
      set('a'),
      set('missing'),
      set(null, true, { hasSet: null }),
      set('b', true, { matchId: 'other' }),
    ])!
    expect(data.home).toMatchObject({
      total: 10,
      known: 6,
      manual: 5,
      first: { target: 'f', count: 2, choices: 6 },
    })
    expect(distributionView(data, match, analytics)[0]!.rows).toHaveLength(5)
  })
  it('does not manufacture a score when there are no valid players, stale data or no set', () => {
    expect(distributionScene(match, null, [set()])).toBeNull()
    expect(distributionScene(match, analytics, [])).toBeNull()
    expect(
      distributionScene(match, analytics, [
        set('b', true, { hasSet: false }),
        set(null),
        set('x'),
        set('a'),
      ]),
    ).toBeNull()
    expect(distributionScene(match, { ...analytics, players: [] }, [set()])).toBeNull()
    expect(
      distributionScene(match, { ...analytics, match: { ...analytics.match, id: 'other' } }, [
        set(),
      ]),
    ).toBeNull()
    expect(distributionView(scene, match, { ...analytics, players: [] })[0]!.stats).toBeNull()
  })
  it('rejects invalid subtotals, extra text, duplicates and oversized fields at all scene boundaries', () => {
    const first = scene.home!.first!
    const cases = [
      { ...scene, notes: 'private' },
      { ...scene, away: [] },
      { ...scene, home: null },
      ...[
        { total: 0 },
        { total: 1 },
        { total: 10000 },
        { known: NaN },
        { known: -1 },
        { known: 2.3 },
        { manual: 2 },
        { team: 't'.repeat(65) },
        { notes: 'private' },
        { second: first },
        ...[
          { manual: 3 },
          { count: 3 },
          { choices: 1 },
          { choices: 3 },
          { count: 0 },
          { target: 'a' },
          { setter: 'a'.repeat(65) },
          { target: 'https://example.com' },
          { text: 'private' },
        ].map(change => ({ first: { ...first, ...change } })),
      ].map(change => ({ ...scene, home: { ...scene.home, ...change } })),
    ]
    for (const invalid of cases) {
      expect(validDistribution(invalid)).toBe(false)
      expect(parseStageScene(invalid)).toBeNull()
      expect(parseStageCue({ ...DEFAULT_CUE, scene: invalid })).toBeNull()
      expect(parseStageAir({ sceneId: 'v', scene: invalid })).toBeNull()
    }
  })
})

function play(patch: Partial<ScoutRow> = {}, sources: Partial<ScoutRow['sources']> = {}) {
  return set('e', true, {
    hasReception: true,
    receiverId: 'b',
    hasAttack: true,
    ...patch,
    sources: {
      receiverId: 'manual',
      setterId: 'manual',
      targetId: 'manual',
      attackerId: 'manual',
      ...sources,
    } as ScoutRow['sources'],
  })
}
describe('stage attack and connection cards', () => {
  it('uses actual contacts, permits receiver-to-hitter returns and requires all three identities for a connection', () => {
    const data = connectionsScene(match, analytics, [
      play(),
      play({}, { receiverId: 'machine' }),
      play({ attackerId: 'b' }),
      play({ attackerId: null }),
      play({ setterId: 'b' }),
      play({ setterId: 'c' }),
      play({ receiverId: 'x' }),
      play({ receiverId: 'missing' }),
      play({}, { attackerId: 'unknown' }),
      play({ hasSet: false }),
      play({ hasReception: null }),
      play({ hasAttack: false }),
      play({ matchId: 'other' }),
      play({ teamId: 'away', receiverId: 'y', setterId: 'x', attackerId: null }),
    ])!
    expect(data.home).toMatchObject({
      total: 9,
      known: 3,
      manual: 2,
      first: { receiver: 'b', setter: 'a', attacker: 'c', count: 2, manual: 1 },
      second: { receiver: 'b', setter: 'a', attacker: 'b', count: 1, manual: 1 },
      third: null,
    })
    expect(data.away).toMatchObject({ total: 1, known: 0, first: null })
    const view = connectionsView(data, match, analytics)
    expect(view[0]!.rows[0]).toEqual({
      ids: ['b', 'a', 'c'],
      receiver: '#2 Player 1',
      setter: '#1 Player 0',
      attacker: '#3 Player 2',
      count: 2,
      manual: 1,
      ratio: 2 / 3,
    })
    expect(view[1]!.rows).toEqual([])
  })
  it('retains the full denominator outside the top three and counts actual hitters even on second-ball attacks', () => {
    const plays = [
      play(),
      play({}, { attackerId: 'machine' }),
      play({ setterId: 'd' }),
      play({ hasSet: false }),
      play({ attackerId: 'b', setterId: 'a' }),
      play({ attackerId: 'b', setterId: 'd' }),
      play({ attackerId: 'd', hasSet: false }),
      play({ attackerId: 'f' }),
      play({ attackerId: null }),
      play({ attackerId: 'x' }),
      play({}, { attackerId: 'unknown' }),
      play({ hasAttack: null }),
      play({ matchId: 'other' }),
    ]
    const data = attackersScene(match, analytics, plays)!
    expect(data.home).toEqual({
      team: 'home',
      total: 11,
      known: 8,
      manual: 7,
      ...placesOf('attackers', [
        { attacker: 'c', count: 4, manual: 3, won: 0, setter: 'a', setterCount: 2 },
        { attacker: 'b', count: 2, manual: 2, won: 0, setter: null, setterCount: null },
        { attacker: 'd', count: 1, manual: 1, won: 0, setter: null, setterCount: null },
        { attacker: 'f', count: 1, manual: 1, won: 0, setter: 'a', setterCount: 1 },
      ]),
    })
    const view = attackersView(data, match, analytics)
    expect(view[0]!.rows).toHaveLength(4)
    expect(view[0]!.rows[0]).toEqual({
      id: 'c',
      attacker: '#3 Player 2',
      count: 4,
      manual: 3,
      won: 0,
      setter: '#1 Player 0',
      setterCount: 2,
      ratio: 0.5,
    })
    expect(view[0]!.rows[1]).toMatchObject({ setter: null, setterCount: null, ratio: 0.25 })
    expect(view[1]!.stats).toBeNull()
    const chains = connectionsScene(match, analytics, plays)!
    const rows = connectionsView(chains, match, analytics)[0]!.rows
    expect(rows.reduce((sum, row) => sum + row.count, 0)).toBe(chains.home!.known)
  })
  it('shows every setter, or the one and the set that were chosen', () => {
    const plays = [
      play(),
      play(),
      play({ setterId: 'd', targetId: 'b' }),
      play({ setterId: 'd', targetId: 'b', setNumber: 2 }),
    ]
    const all = distributionScene(match, analytics, plays)!
    expect(distributionView(all, match, analytics)[0]!.others).toMatchObject([{ count: 2 }])
    const other = distributionScene(match, analytics, plays, { set: null, home: 'd', away: null })!
    expect(other.home!.first).toMatchObject({ setter: 'd', count: 2 })
    expect(other.home!.others.a).toMatchObject({ setter: 'a', count: 2 })
    const second = distributionScene(match, analytics, plays, { set: 2, home: null, away: null })!
    expect(second.home!.known).toBe(1)
    expect(settersOf(match, analytics, plays, null).home.map(item => item.id)).toEqual(['a', 'd'])
    expect(settersOf(match, analytics, plays, 2).home.map(item => item.id)).toEqual(['d'])
    expect(validDistribution({ ...all, pick: { set: 'x', home: null, away: null } })).toBe(false)
  })
  it('counts an attack as won when it ended the rally', () => {
    const hits = { ...analytics, action_events: [{ id: 'k1', wins_rally: true }, { id: 'k2' }] }
    const data = attackersScene(match, hits as unknown as CoachMatchAnalytics, [
      play({ attackId: 'k1' }),
      play({ attackId: 'k2' }),
    ])!
    expect(data.home!.first).toMatchObject({ count: 2, won: 1 })
  })
  it('follows the setter who sets most, not the one with a single target', () => {
    const data = distributionScene(match, analytics, [
      ...['b', 'b', 'c', 'd'].map(id => set(id)),
      ...['e', 'e', 'e'].map(id => set(id, true, { setterId: 'f' })),
    ])!
    expect(data.home).toMatchObject({
      known: 7,
      first: { setter: 'a', target: 'b', count: 2, choices: 4 },
      third: { setter: 'a' },
      fourth: null,
    })
  })
  it('ignores invalid setter information without substituting the intended target', () => {
    const data = attackersScene(match, analytics, [
      play({ setterId: 'c' }),
      play({ setterId: 'x' }),
      play({ hasSet: null }),
      play({}, { setterId: 'unknown' }),
    ])!
    expect(data.home!.first).toEqual({
      attacker: 'c',
      count: 4,
      manual: 4,
      won: 0,
      setter: null,
      setterCount: null,
    })
  })
  it('disables empty scenes and drops stale rosters at display time', () => {
    for (const create of [connectionsScene, attackersScene]) {
      expect(create(match, null, [play()])).toBeNull()
      expect(
        create(match, { ...analytics, match: { ...analytics.match, id: 'old' } }, [play()]),
      ).toBeNull()
      expect(create(match, analytics, [])).toBeNull()
      expect(
        create(match, analytics, [play({ attackerId: null }), play({ attackerId: 'x' })]),
      ).toBeNull()
      expect(create(match, { ...analytics, players: [] }, [play()])).toBeNull()
    }
    const stale = {
      ...analytics,
      players: analytics.players.filter(p => p.roster_entry_id !== 'a'),
    }
    expect(
      connectionsView(connectionsScene(match, analytics, [play(), play()])!, match, stale)[0]!
        .stats,
    ).toBeNull()
    expect(
      attackersView(attackersScene(match, analytics, [play()])!, match, stale)[0]!.stats,
    ).toBeNull()
  })
  it('rejects invalid denominators, holes, duplicate players, oversized fields and private payloads', () => {
    const connections = connectionsScene(match, analytics, [play(), play()])!
    const attackers = attackersScene(match, analytics, [play(), play()])!
    expect(validConnections(attackers)).toBe(false)
    expect(validAttackers(connections)).toBe(false)
    for (const card of [connections, attackers]) {
      expect(parseStageCue({ ...DEFAULT_CUE, scene: card })?.scene).toEqual(card)
      expect(parseStageAir({ sceneId: 'preview', scene: card })?.scene).toEqual(card)
      const isConnection = card.kind === 'connections'
      const check = isConnection ? validConnections : validAttackers
      const team = card.home!,
        first = team.first!
      const encoded = JSON.stringify(card)
      expect(check(JSON.parse(encoded))).toBe(true)
      expect(encoded).not.toMatch(/提醒|notes|Player|rally|\[/)
      const edits = [
        { attacker: 'a' },
        { attacker: '' },
        { count: 0 },
        { manual: 3 },
        { manual: 1 },
        { setter: 'a'.repeat(65) },
        { notes: 'private' },
        ...(isConnection
          ? [{ receiver: 'a' }, { receiver: 'x/y' }, { setter: null }, { setterCount: 2 }]
          : [
              { setterCount: 0 },
              { setterCount: 3 },
              { setterCount: null },
              { setter: null },
              { receiver: 'b' },
              { won: 3 },
              { won: -1 },
            ]),
      ]
      for (const invalid of [
        { ...card, extra: 'secret' },
        { ...card, away: team },
        { ...card, home: [] },
        { ...card, home: null },
        ...[
          { total: 0 },
          { total: 10000 },
          { team: '!' },
          { known: 1 },
          { known: 3, total: 3 },
          { known: NaN },
          { manual: 3 },
          { known: 1.5 },
          { fourth: first },
          { first: null, second: first },
          { second: first, total: 4, known: 4, manual: 4 },
          ...edits.map(change => ({ first: { ...first, ...change } })),
        ].map(change => ({ ...card, home: { ...team, ...change } })),
      ])
        expect(check(invalid)).toBe(false)
    }
  })
})
