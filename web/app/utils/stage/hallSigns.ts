import type { CoachRally, CoachMatchState } from '~/lib/coach/coachDomain'
import type { HallSign } from '~/lib/twin/signs'
import { stageScore } from './stagePresentation'

/** What stands behind the two halves in the 3D hall while a rally is played: only sure figures. */
export function hallSigns(
  match: CoachMatchState['match'],
  rally: CoachRally | null | undefined,
): { left: HallSign; right: HallSign } | null {
  if (!rally) return null
  const score = stageScore(match, rally, false)
  if (!score) return null
  const sign = (side: 'home' | 'away'): HallSign => ({
    name: score[side].team.name,
    points: score[side].points,
  })
  const swapped = rally.submission.left_team_id === score.away.team.id
  return swapped
    ? { left: sign('away'), right: sign('home') }
    : { left: sign('home'), right: sign('away') }
}
