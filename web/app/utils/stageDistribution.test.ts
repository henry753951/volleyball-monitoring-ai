import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { DEFAULT_CUE, parseStageAir, parseStageCue, parseStageScene } from '~/lib/stageLink'
import type { ScoutRow } from './scouting'
import { distributionScene, distributionView, validDistribution } from './stageDistribution'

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
    expect(distributionView(data, match, analytics)[0]!.rows).toHaveLength(4)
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
