import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import type { StageScene } from '~/lib/stage/stageLink'

type Point = { x: number; y: number }
type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]

/**
 * Where a ball came down beyond the net, seen by the one who hit it: `depth` 0 is the net and 1
 * the end line, `across` 0 is their left hand. Both teams and both ends of the hall become the same.
 */
export interface ZoneSpot {
  id: string
  depth: number
  across: number
  won: boolean
}
export function landingSpot(end: Point | null, side: string | null) {
  if (!end || (side !== 'left' && side !== 'right')) return null
  const depth = side === 'left' ? (end.x - 0.5) * 2 : (0.5 - end.x) * 2
  // It never came over the net; or the position is measured far outside the hall.
  if (depth <= 0 || depth > 1.7 || end.y < -0.7 || end.y > 1.7) return null
  return { depth, across: side === 'left' ? end.y : 1 - end.y }
}
export const isIn = (spot: Pick<ZoneSpot, 'depth' | 'across'>) =>
  spot.depth <= 1 && spot.across >= 0 && spot.across <= 1

export interface ZoneCell {
  /** 0 is at the net. */
  row: number
  column: number
  count: number
  won: number
  /** Of all balls in the court. */
  share: number
  /** 0 to 1, compared with the fullest cell. */
  weight: number
}
export function zoneCells(spots: readonly ZoneSpot[], size: number): ZoneCell[] {
  const cells = Array.from({ length: size * size }, (_, index) => ({
    row: Math.floor(index / size),
    column: index % size,
    count: 0,
    won: 0,
  }))
  const inside = spots.filter(isIn)
  const place = (value: number) => Math.min(size - 1, Math.floor(value * size))
  for (const spot of inside) {
    const cell = cells[place(spot.depth) * size + place(spot.across)]!
    cell.count += 1
    if (spot.won) cell.won += 1
  }
  const most = Math.max(1, ...cells.map(cell => cell.count))
  return cells.map(cell => ({
    ...cell,
    share: inside.length ? cell.count / inside.length : 0,
    weight: cell.count / most,
  }))
}

/** Fewer balls than this say nothing about a player or a team. */
export const ENOUGH_BALLS = 8
const CLEARLY = 0.2
/** The part of the court that stands out, or null when none does or too few balls were seen. */
export function busiestZone(spots: readonly ZoneSpot[]): ZoneCell | null {
  const inside = spots.filter(isIn).length
  if (inside < ENOUGH_BALLS) return null
  const [first, second] = zoneCells(spots, 3).toSorted((left, right) => right.count - left.count)
  return first && first.share >= CLEARLY && first.count > (second?.count ?? 0) ? first : null
}

/** The nine parts by the numbers that players use for them. Read from the net, from the hitter. */
const NAMES = [
  ['網前 2 號位', '網前 3 號位', '網前 4 號位'],
  ['中場靠 1 號位', '中場中間', '中場靠 5 號位'],
  ['後排 1 號位', '後排 6 號位', '後排 5 號位'],
] as const
export const zoneName = (cell: Pick<ZoneCell, 'row' | 'column'>) => NAMES[cell.row]![cell.column]!

export type ZonesScene = Extract<StageScene, { kind: 'zones' }>
/** The balls of a scene. For `weak` these are the balls that the other team won the rally with. */
export function sceneSpots(
  analytics: CoachMatchAnalytics,
  teams: { home: { id: string }; away: { id: string } },
  scene: Pick<ZonesScene, 'side' | 'rosterEntryId' | 'show'>,
): ZoneSpot[] {
  const own = teams[scene.side].id
  const wanted = (hit: Hit) =>
    scene.show === 'weak'
      ? hit.wins_rally && hit.team_id !== null && hit.team_id !== own
      : hit.action_key === (scene.show === 'serve' ? 'serve' : 'spike') &&
        (scene.rosterEntryId ? hit.roster_entry_id === scene.rosterEntryId : hit.team_id === own)
  return (analytics.action_events ?? []).filter(wanted).flatMap(hit => {
    const spot = landingSpot(hit.route_end, hit.court_side)
    return spot ? [{ ...spot, id: hit.id, won: Boolean(hit.wins_rally) }] : []
  })
}
export const ZONE_TITLES = { attack: '殺球落點', serve: '發球落點', weak: '失分區域' } as const
