import type { BallTrackPoint } from './ball-track.js'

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
const WIDE = 9
/** The middle of a ball that lies on the floor. */
const DOWN_M = 0.3
/** Nearer to a line than this it could be either; on the test match 31 of 34 others were right. */
const UNSURE_M = 0.6

export function landingOf(
  last: Pick<Hit, 'anchor_time_us' | 'court_side'>,
  track: readonly BallTrackPoint[],
  teams: { left: string; right: string },
): Omit<BallLanding, 'rally_id'> | null {
  const from = Number(last.anchor_time_us) / 1_000_000 + 0.1
  const down = track.find(([at, , , height]) => at > from && height <= DOWN_M)
  if (!down) return null
  const [, x, y] = down
  if (x > UNSURE_M && x < LONG - UNSURE_M && y > UNSURE_M && y < WIDE - UNSURE_M)
    return { x, y, place: 'in', winner_team_id: x < LONG / 2 ? teams.right : teams.left }
  const far = x < -UNSURE_M || x > LONG + UNSURE_M || y < -UNSURE_M || y > WIDE + UNSURE_M
  // Out counts against the team that touched it last.
  if (!far || (last.court_side !== 'left' && last.court_side !== 'right')) return null
  return {
    x,
    y,
    place: 'out',
    winner_team_id: last.court_side === 'left' ? teams.right : teams.left,
  }
}

const AT_ONCE = 3
/** Those of a whole match. Rallies whose ball was not seen on the floor are left out. */
export async function matchLandings(
  hits: readonly Hit[],
  sidesOf: (rallyId: string) => { left: string; right: string } | null,
  read: (analysisRunId: string) => Promise<BallTrackPoint[] | null>,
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
        const track =
          sides && hit.analysis_run_id ? await read(hit.analysis_run_id).catch(() => null) : null
        const landing = track && landingOf(hit, track, sides!)
        if (landing) found.push({ rally_id: hit.rally_id, ...landing })
      }
    }),
  )
  return found
}
