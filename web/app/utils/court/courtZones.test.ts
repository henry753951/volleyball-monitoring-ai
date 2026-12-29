import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { busiestZone, landingSpot, sceneSpots, zoneCells, zoneName } from './courtZones'

const spot = (depth: number, across: number, won = false) => ({ id: '', depth, across, won })

describe('where the balls come down', () => {
  it('reads both ends of the hall the same way', () => {
    const left = landingSpot({ x: 0.9, y: 0.2 }, 'left')!
    const right = landingSpot({ x: 0.1, y: 0.8 }, 'right')!
    expect(left.depth).toBeCloseTo(0.8)
    expect(right.depth).toBeCloseTo(left.depth)
    expect(right.across).toBeCloseTo(left.across)
    expect(landingSpot({ x: 0.3, y: 0.5 }, 'left')).toBeNull()
    expect(landingSpot(null, 'left')).toBeNull()
  })
  it('counts the cells, without the balls that went out', () => {
    const cells = zoneCells(
      [spot(0.9, 0.9, true), spot(0.95, 0.8), spot(0.1, 0.1), spot(1.2, 0.5)],
      3,
    )
    expect(cells.at(-1)).toMatchObject({ row: 2, column: 2, count: 2, won: 1, weight: 1 })
    expect(cells.at(-1)!.share).toBeCloseTo(2 / 3)
    expect(cells.reduce((sum, cell) => sum + cell.count, 0)).toBe(3)
  })
  it('names a zone only when it stands out in enough balls', () => {
    const many = Array.from({ length: 5 }, () => spot(0.9, 0.9))
    expect(busiestZone(many)).toBeNull()
    const enough = [...many, spot(0.1, 0.1), spot(0.5, 0.5), spot(0.5, 0.1)]
    expect(zoneName(busiestZone(enough)!)).toBe('後排 5 號位')
    const even = [0.1, 0.5, 0.9].flatMap(depth =>
      [0.1, 0.5, 0.9].map(across => spot(depth, across)),
    )
    expect(busiestZone(even)).toBeNull()
  })
  it('takes the winning balls of the other team as the weak zone', () => {
    const hit = (id: string, team: string, key: string, wins = false) => ({
      id,
      team_id: team,
      action_key: key,
      wins_rally: wins,
      roster_entry_id: null,
      court_side: 'left',
      route_end: { x: 0.8, y: 0.5 },
    })
    const analytics = {
      action_events: [hit('1', 'a', 'spike'), hit('2', 'b', 'spike', true), hit('3', 'b', 'serve')],
    } as unknown as CoachMatchAnalytics
    const teams = { home: { id: 'a' }, away: { id: 'b' } }
    const of = (side: 'home' | 'away', show: 'attack' | 'serve' | 'weak') =>
      sceneSpots(analytics, teams, { side, show, rosterEntryId: null }).map(item => item.id)
    expect([
      of('home', 'attack'),
      of('home', 'weak'),
      of('away', 'serve'),
      of('away', 'weak'),
    ]).toEqual([['1'], ['2'], ['3'], []])
  })
})
