import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import type { HallCue, HallShow } from '~/lib/twin/show'
import type { BallRoute } from './stageBallRoute'
import { rallyHits } from './stageRally'

/** A tip is nothing to shout about. */
const LOUD_KMH = 60
const SAME_S = 0.12
/** When nobody saw the ball come down, the point is made this long after the last touch. */
const UNSEEN_S = 0.7

/** What the 3D hall answers in a rally: every touch, the speed of a hit, and the point. */
export function hallShow(
  replay: CoachRallyReplay | null,
  route: BallRoute | null,
  fps: number,
): HallShow | null {
  if (!replay?.analysis) return null
  const { left_team, right_team, outcome } = replay.rally
  const sideOf = (team: string | null | undefined) =>
    team === left_team.id ? 'left' : team === right_team.id ? 'right' : null
  const hits = rallyHits(replay, new Map())
  const cues: HallCue[] = hits.flatMap(hit => {
    const side = sideOf(hit.teamId)
    if (!side) return []
    const spot = route?.stops.find(stop => Math.abs(stop.at - hit.at) < SAME_S)
    const loud = (hit.label === '發球' || hit.label === '殺球') && (hit.kmh ?? 0) >= LOUD_KMH
    return [
      {
        at: hit.at,
        side,
        spot: spot ? { x: spot.x, y: spot.y } : null,
        words: loud ? `${hit.label} ${Math.round(hit.kmh!)} km/h` : null,
      },
    ]
  })
  const winner = sideOf(outcome?.scoring_team?.id)
  const last = hits.at(-1)
  if (winner && last) {
    const { landing } = route ?? {}
    cues.push({
      at: landing?.at ?? last.at + UNSEEN_S,
      side: winner,
      spot: landing ? { x: landing.x, y: landing.y } : null,
      words: '得分',
      point: true,
    })
  }
  return { fps, cues }
}
