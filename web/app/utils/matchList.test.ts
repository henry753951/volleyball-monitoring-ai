import { describe, expect, it } from 'vitest'
import { matchListRows, noteBeside } from './matchList'

const NOW = Date.parse('2026-12-24T04:00:00.000Z')
const teams = [
  { id: 'a', name: 'Iran', shortName: 'IRI' },
  { id: 'b', name: 'Taipei', shortName: 'TPE' },
]
function set(setNumber: number, leftScore: number, rightScore: number, left = 'a') {
  return {
    id: `s${setNumber}`,
    setNumber,
    status: 'LIVE',
    leftScore,
    rightScore,
    winningTeamId: null,
    sideAssignments: [
      {
        id: 'x',
        effectiveFromRallyOrdinal: 1,
        effectiveToRallyOrdinal: null,
        leftTeamId: left,
        rightTeamId: left === 'a' ? 'b' : 'a',
      },
    ],
  }
}
function match(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: 'Iran vs Taipei（內部備註）',
    status: 'LIVE',
    scheduledAt: null,
    teams,
    sets: [] as ReturnType<typeof set>[],
    captureSessions: [
      {
        status: 'FINISHED',
        health: 'OFFLINE',
        sourceKind: 'youtube_vod',
        startedAt: '2026-08-20T04:00:00.000Z',
        endedAt: null,
      },
    ],
    ...overrides,
  } as Parameters<typeof matchListRows>[0][number]
}

describe('match list', () => {
  it('puts the match on air first and then the newest', () => {
    const live = {
      status: 'LIVE',
      health: 'HEALTHY',
      sourceKind: 'youtube_live',
      startedAt: '2026-01-01T04:00:00.000Z',
      endedAt: null,
    }
    const rows = matchListRows(
      [
        match('old', { scheduledAt: '2025-07-19T04:00:00.000Z' }),
        match('new'),
        match('live', { captureSessions: [live], sets: [set(1, 25, 20), set(2, 4, 3)] }),
      ],
      NOW,
    )
    expect(rows.map(row => row.id)).toEqual(['live', 'new', 'old'])
    expect(rows.map(row => row.line)).toEqual(['第 2 局', '8/20', '2025/7/19'])
  })

  it('shows sets and points per team, whichever side it played on', () => {
    const [row] = matchListRows(
      [match('m', { sets: [set(1, 25, 15), set(2, 25, 21, 'b'), set(3, 25, 17)] })],
      NOW,
    )
    expect(row!.label).toBe('Iran 對 Taipei')
    expect(row!.note).toBeNull()
    expect(row!.sides.map(side => side.won)).toEqual([2, 1])
    expect(row!.sides.map(side => side.lost)).toEqual([false, true])
    expect(row!.sides[1]!.points.map(point => point.value)).toEqual([15, 25, 17])
    expect(row!.spoken).toContain('局數 2 比 1')
  })

  it('does not call a match without points 0 to 0', () => {
    const [row] = matchListRows([match('m', { sets: [set(1, 0, 0)] })], NOW)
    expect(row!.sides.map(side => side.won)).toEqual([null, null])
    expect(row!.sides[0]!.points).toEqual([])
  })

  it('leaves the teams out of the second line', () => {
    const note = (text: string) => noteBeside({ home: 'Iran', away: 'Taipei', note: text })
    expect(note('U17 Iran vs Taipei')).toBe('U17')
    expect(note('Cup · Gold Medal · Taipei vs Iran · Day 2')).toBe('Cup · Gold Medal · Day 2')
    expect(note('U17 TPE vs PAK 第三局')).toBe('U17 TPE vs PAK 第三局')
    expect(noteBeside({ home: 'A(1)', away: 'B', note: null })).toBeNull()
  })
})
