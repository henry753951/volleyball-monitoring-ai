import type { BallPath, BallPathPoint } from '@volleyball-monitoring/contracts'

/** A serve or an attack in the air: its points from the hit until the next touch or the floor. */
export interface BallFlight {
  /** The hit, as in the analytics of the match. */
  id: string
  points: BallPathPoint[]
}
interface Hit {
  id: string
  rally_id: string
  analysis_run_id: string | null
  action_key: string
  anchor_time_us: string
}
const FLIES = new Set(['serve', 'spike'])
const LONGEST_S = 2.4
/** The middle of a ball that lies on the floor. */
const DOWN_M = 0.25
const STEP_S = 1 / 17
/** The stored analysis of a rally is large; many at once would fill the memory. */
const AT_ONCE = 3

/** The flights of one rally, thin enough to send those of a whole match at once. */
export function flightsOf(hits: readonly Hit[], path: BallPath): BallFlight[] {
  const ordered = hits.toSorted(
    (left, right) => Number(left.anchor_time_us) - Number(right.anchor_time_us),
  )
  return ordered.flatMap((hit, index) => {
    if (!FLIES.has(hit.action_key)) return []
    const from = Number(hit.anchor_time_us) / 1_000_000
    const next = ordered[index + 1]
    // The same end as everywhere: the next touch, or the place where the ball came down.
    const end = next ? Number(next.anchor_time_us) / 1_000_000 : (path.landing?.at ?? Infinity)
    const to = Math.min(from + LONGEST_S, end)
    const points: BallPathPoint[] = []
    for (const point of path.points) {
      const [at, , , height] = point
      if (at < from - 0.02 || at > to + 0.02) continue
      const down = height <= DOWN_M && at > from + 0.1
      const last = points.at(-1)
      if (last && !down && at - last[0] < STEP_S) continue
      points.push(point)
      if (down) break
    }
    return points.length > 2 ? [{ id: hit.id, points }] : []
  })
}

/** Those of all rallies. A rally whose track cannot be read is left out. */
export async function matchFlights(
  hits: readonly Hit[],
  read: (analysisRunId: string) => Promise<BallPath | null>,
): Promise<BallFlight[]> {
  const rallies = new Map<string, Hit[]>()
  for (const hit of hits) {
    if (!hit.analysis_run_id) continue
    const list = rallies.get(hit.analysis_run_id)
    if (list) list.push(hit)
    else rallies.set(hit.analysis_run_id, [hit])
  }
  const waiting = [...rallies]
  const found: BallFlight[] = []
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let entry = waiting.shift(); entry; entry = waiting.shift()) {
        const [run, own] = entry
        const path = await read(run).catch(() => null)
        if (path) found.push(...flightsOf(own, path))
      }
    }),
  )
  return found
}
