import { judgePlace, type BallPath } from '@volleyball-monitoring/contracts'

/** Where a rally ended by the ball itself: a second opinion on who got the point. */
export interface BallLanding {
  rally_id: string
  /** Metres along and across the court. */
  x: number
  y: number
  place: 'in' | 'out'
  winner_team_id: string
}
interface Hit {
  rally_id: string
  analysis_run_id: string | null
  anchor_time_us: string
  court_side: string | null
}
const LONG = 18
/** The middle of a ball that lies on the floor. */
const DOWN_M = 0.3

/** Where the ball came down after the last touch, if it was seen there. */
function floorOf(path: BallPath, from: number) {
  if (path.landing) return path.landing.seen ? path.landing : null
  if (path.whole) return null
  const down = path.points.find(
    ([at, , , height, guessed]) => at > from + 0.1 && height <= DOWN_M && !guessed,
  )
  return down ? { along: down[1], across: down[2] } : null
}

export function landingOf(
  last: Pick<Hit, 'anchor_time_us' | 'court_side'>,
  path: BallPath,
  teams: { left: string; right: string },
): Omit<BallLanding, 'rally_id'> | null {
  const down = floorOf(path, Number(last.anchor_time_us) / 1_000_000)
  const place = down && judgePlace(down.along, down.across)
  if (!down || !place) return null
  const { along: x, across: y } = down
  if (place === 'in')
    return { x, y, place, winner_team_id: x < LONG / 2 ? teams.right : teams.left }
  // Out counts against the team that touched it last.
  if (last.court_side !== 'left' && last.court_side !== 'right') return null
  return { x, y, place, winner_team_id: last.court_side === 'left' ? teams.right : teams.left }
}

const AT_ONCE = 3
/** Those of a whole match. Rallies whose ball was not seen on the floor are left out. */
export async function matchLandings(
  hits: readonly Hit[],
  sidesOf: (rallyId: string) => { left: string; right: string } | null,
  read: (analysisRunId: string) => Promise<BallPath | null>,
): Promise<BallLanding[]> {
  const last = new Map<string, Hit>()
  for (const hit of hits) {
    const known = last.get(hit.rally_id)
    if (!known || Number(hit.anchor_time_us) >= Number(known.anchor_time_us))
      last.set(hit.rally_id, hit)
  }
  const waiting = [...last.values()]
  const found: BallLanding[] = []
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let hit = waiting.shift(); hit; hit = waiting.shift()) {
        const sides = sidesOf(hit.rally_id)
        const path =
          sides && hit.analysis_run_id ? await read(hit.analysis_run_id).catch(() => null) : null
        const landing = path && landingOf(hit, path, sides!)
        if (landing) found.push({ rally_id: hit.rally_id, ...landing })
      }
    }),
  )
  return found
}
