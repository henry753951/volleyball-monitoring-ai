import { expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  filterScouting,
  scoutingBreakdown,
  scoutingDistribution,
  scoutingPaths,
  scoutingRows,
  type ScoutNote,
} from './scouting'

type Event = NonNullable<CoachMatchAnalytics['action_events']>[number]
function event(second: number, action: string, id: string | null, team = 'a'): Event {
  return {
    id: 'ball:r:' + second,
    rally_id: 'r',
    set_number: 1,
    rally_ordinal: 1,
    analysis_run_id: 'run',
    track_id: 3,
    roster_entry_id: id,
    team_id: team,
    anchor_time_us: String(second * 1e6),
    action_key: action,
    action_label: action,
    action_confidence: null,
    result_key: null,
    route_start: { x: 1.2, y: -0.05 },
    route_end: { x: 0.1, y: 0.4 },
    court_side: null,
    outcome: 'won',
  }
}
const serve = event(1, 'serve', 'b4', 'b')
const pass = event(2, 'receive', 'a11')
const set = event(3, 'set', 'a4')
const spike = { ...event(4, 'spike', 'a8'), wins_rally: true }
function analytics(events: Event[] = [serve, pass, set, spike], count = 1) {
  return {
    match: { id: 'm' },
    teams: [{ id: 'a' }, { id: 'b' }],
    rallies: Array.from({ length: count }, (_, i) => ({
      id: i ? 'r' + i : 'r',
      set_number: 1,
      ordinal: i + 1,
      scoring_team_id: 'a',
    })),
    players: ['a11', 'a4', 'a6', 'a8', 'b4'].map(id => ({
      roster_entry_id: id,
      team_id: id[0],
      jersey_number: id.slice(1),
    })),
    action_events: events,
  } as unknown as CoachMatchAnalytics
}
const row = (note: ScoutNote = {}, events?: Event[]) =>
  scoutingRows(analytics(events), { r: note })[0]!

it('joins only the first receiving possession and keeps court, point and single-attack facts separate', () => {
  const play = row({}, [
    event(8, 'spike', 'a6'),
    event(7, 'set', 'a8'),
    event(5, 'receive', 'b4', 'b'),
    spike,
    pass,
    serve,
    set,
  ])
  expect(play).toMatchObject({
    teamId: 'a',
    receiverId: 'a11',
    hasReception: true,
    hasSet: true,
    setterId: 'a4',
    targetId: 'a8',
    hasAttack: true,
    attackerId: 'a8',
    attackPoint: { x: 1.2, y: -0.05 },
    result: null,
    landing: null,
    quality: null,
    organization: null,
    rotation: null,
    receiveType: null,
    attackType: null,
    winnerTeamId: 'a',
    seconds: 2,
    setterSeconds: 3,
    attackSeconds: 4,
    source: 'machine',
    sources: { targetId: 'machine', result: 'unknown' },
  })
})
it('does not turn later digs, ambiguous opening passes, or unknown contacts into receptions or sets', () => {
  for (const events of [
    [spike, event(5, 'receive', 'a11'), event(6, 'set', 'a4')],
    [pass, set, spike],
    [serve, event(2, 'spike_receive', 'a11'), set, spike],
    [serve, event(2, 'dig', 'a11'), set, spike],
    [serve, event(2, 'receive', 'b4', 'b'), set, spike],
  ]) {
    expect(row({}, events)).toMatchObject({
      hasReception: null,
      receiverId: null,
      setterId: null,
      attackerId: null,
    })
  }
  expect(row({}, [event(2, 'serve_receive', 'a11'), set, spike]).setterId).toBe('a4')
  expect(row({}, [serve, pass, event(2.5, 'hit', null), set, spike])).toMatchObject({
    receiverId: 'a11',
    hasSet: null,
    targetId: null,
  })
  expect(row({}, [serve, pass, event(3, 'set', 'b4', 'b'), spike])).toMatchObject({
    hasSet: false,
    hasAttack: false,
    attackerId: null,
  })
})
it('keeps a second-touch attack but does not invent its set or a target', () => {
  expect(row({}, [serve, pass, spike])).toMatchObject({
    hasSet: false,
    targetId: null,
    hasAttack: true,
    attackerId: 'a8',
  })
  expect(row({}, [serve, pass, set])).toMatchObject({
    hasSet: true,
    targetId: null,
    hasAttack: null,
  })
  expect(row({}, [serve, pass, set, event(4, 'spike', 'b4', 'b')])).toMatchObject({
    hasAttack: false,
    targetId: null,
  })
})
it('supports a manual recipient distinct from the attacker and a set without an attack', () => {
  const manual = row({
    setterId: 'a11',
    organization: 'repair',
    targetId: 'a6',
    quality: '原文',
    receiveType: '原球種',
    attackType: '原攻擊',
  })
  expect(manual).toMatchObject({
    setterId: 'a11',
    attackerId: 'a8',
    targetId: 'a6',
    organization: 'repair',
    quality: '原文',
    receiveType: '原球種',
    attackType: '原攻擊',
    sources: { targetId: 'manual', attackerId: 'machine' },
  })
  expect(
    row({ hasAttack: false, targetId: 'a6', landing: '舊位置', result: '舊結果' }),
  ).toMatchObject({
    hasSet: true,
    targetId: 'a6',
    attackerId: null,
    landing: null,
    result: null,
    attackPoint: null,
    attackSeconds: null,
  })
  expect(row({ hasAttack: false })).toMatchObject({ targetId: null, attackerId: null })
  expect(row({ targetId: null })).toMatchObject({
    targetId: null,
    attackerId: 'a8',
    sources: { targetId: 'manual' },
  })
  expect(row({ attackerId: 'a6' }).targetId).toBeNull()
})
it('drops stale downstream data after a team correction, a rejected reception or a rejected set', () => {
  const changed = row({ teamId: 'b', receiverId: 'b4', targetId: 'a4' })
  expect(changed).toMatchObject({
    teamId: 'b',
    receiverId: 'b4',
    seconds: null,
    targetId: null,
    attackerId: null,
    setterId: null,
    attackPoint: null,
    setterSeconds: null,
    attackSeconds: null,
    hasSet: null,
    hasAttack: null,
  })
  const stopped = row({
    hasReception: false,
    receiverId: 'a11',
    hasSet: true,
    setterId: 'a4',
    hasAttack: true,
    quality: '高',
    receiveType: '跳',
    organization: 'normal',
    attackerId: 'a8',
    result: '得分',
    rotation: '1',
  })
  expect(stopped).toMatchObject({
    seconds: null,
    receiverId: null,
    hasSet: false,
    hasAttack: false,
    attackerId: null,
    setterId: null,
    quality: null,
    receiveType: '跳',
    organization: null,
    rotation: '1',
    result: null,
    targetId: null,
  })
  expect(row({ hasSet: false })).toMatchObject({
    hasSet: false,
    organization: null,
    setterId: null,
    targetId: null,
    attackerId: null,
  })
  expect(row({ hasSet: false, hasAttack: true, attackerId: 'a6' })).toMatchObject({
    hasSet: false,
    attackerId: 'a6',
    targetId: null,
  })
})
it('keeps rallies that have no analytics and ignores old-run and wrong-match identities', () => {
  const match = {
    id: 'm',
    teams: [{ id: 'a' }, { id: 'b' }],
    rallies: [
      {
        id: 'r',
        display_set_number: 2,
        display_ordinal: 5,
        scoring_team_id: null,
        submission: { analysis: { id: 'newer' } },
      },
      {
        id: 's',
        display_set_number: 2,
        display_ordinal: 6,
        scoring_team_id: null,
        submission: { analysis: null },
      },
    ],
  } as unknown as CoachMatchState['match']
  const rows = scoutingRows(
    analytics(),
    { s: { teamId: 'a', setterId: 'a6', targetId: 'a8', hasAttack: false } },
    match,
  )
  expect(rows[0]).toMatchObject({ teamId: null, ordinal: 5, seconds: null, source: 'unknown' })
  expect(rows[1]).toMatchObject({
    teamId: 'a',
    ordinal: 6,
    setterId: 'a6',
    targetId: 'a8',
    source: 'manual',
    hasSet: true,
  })
  expect(scoutingRows(null, {}, match)).toHaveLength(2)
  expect(scoutingRows(analytics(), {}, { ...match, id: 'other' })[0]!.setterId).toBeNull()
})
it('counts unknowns separately per setter, organization, quality and team and retains drill-down rows', () => {
  const data = analytics([], 15)
  const notes: Record<string, ScoutNote> = {}
  data.rallies.forEach(
    (r, i) =>
      (notes[r.id] = {
        teamId: i === 14 ? 'b' : 'a',
        receiverId: i === 14 ? null : 'a11',
        setterId: i === 14 ? 'b4' : 'a6',
        targetId: i < 2 ? 'a8' : i < 10 ? 'a4' : null,
        rotation: 'R1',
        occurrence: i < 6 ? '1' : '2',
        organization: i === 12 ? 'normal' : 'repair',
        quality: i === 13 ? '到位' : '未到位',
        lineup: ['a11', 'a6', 'a8', 'a4', null, null],
        hasAttack: false,
      }),
  )
  const rows = scoutingRows(data, notes)
  const groups = scoutingDistribution(rows)
  expect(groups).toHaveLength(4)
  expect(groups[0]).toMatchObject({
    total: 12,
    known: 10,
    unknown: 2,
    targets: [
      { targetId: 'a4', count: 8, ratio: 0.8 },
      { targetId: 'a8', count: 2, ratio: 0.2 },
    ],
  })
  expect(groups[0]!.targets[1]!.rows.map(r => r.rallyId)).toEqual(['r', 'r1'])
  expect(groups[1]!.targets).toEqual([])
  expect(
    filterScouting(rows, { teamId: 'a', rotation: 'R1', occurrence: '1', lineup: notes.r!.lineup }),
  ).toHaveLength(6)
  expect(
    filterScouting(rows, {
      targetId: null,
      teamId: 'a',
      quality: '未到位',
      organization: 'repair',
    }),
  ).toHaveLength(2)
  expect(scoutingPaths(rows)).toEqual([])
})
it('preserves field-level source and separates quality and handler denominators', () => {
  const rows = [
    row({ quality: '到位' }),
    row({ hasSet: false }),
    row({ quality: '到位', targetId: 'a6' }),
    row({ setterId: null }),
  ]
  expect(filterScouting(rows, { targetSource: 'machine' })).toHaveLength(2)
  expect(filterScouting(rows, { targetSource: 'manual' })).toHaveLength(1)
  expect(scoutingBreakdown(rows, 'quality')).toMatchObject({
    total: 4,
    known: 2,
    unknown: 2,
    values: [{ value: '到位', count: 2, ratio: 1 }],
  })
  expect(scoutingBreakdown(rows, 'setterId')).toMatchObject({ total: 4, known: 2, unknown: 2 })
  expect(scoutingPaths(rows)).toMatchObject([
    { receiverId: 'a11', setterId: 'a4', attackerId: 'a8', count: 2 },
  ])
})

it('uses clip-relative analysis anchors and converts capture stamps only for submission contacts', () => {
  const match = {
    id: 'm',
    rallies: [
      {
        id: 'r',
        display_set_number: 1,
        display_ordinal: 1,
        submission: {
          clip: { start_capture_time_us: '1700000000000000', duration_us: '6000000' },
          analysis: { id: 'run' },
        },
      },
    ],
  } as unknown as CoachMatchState['match']
  const receive = { ...pass, action_key: 'serve_receive', anchor_time_us: '1700000001234567' }
  expect(scoutingRows(analytics([pass, serve]), {}, match)[0]!.seconds).toBe(2)
  expect(scoutingRows(analytics([receive]), {}, match)[0]!.seconds).toBeNull()
  expect(
    scoutingRows(analytics([{ ...receive, analysis_run_id: null }]), {}, match)[0]!.seconds,
  ).toBe(1.234567)
  expect(row({ hasReception: null }).seconds).toBeNull()
})

it('keeps a merged setter and target track out of the known choices', () => {
  const invalid = row({}, [serve, pass, set, event(4, 'spike', 'a4')])
  expect(invalid.targetId).toBeNull()
  expect(scoutingDistribution([invalid])[0]).toMatchObject({ total: 1, known: 0, unknown: 1 })
})
