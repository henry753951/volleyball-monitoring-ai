import type { CoachRally, CoachMatchState } from '~/lib/coach/coachDomain'
import type { HallSign } from '~/lib/twin/signs'
import { stageScore } from './stagePresentation'

/** Fewer points in a row are nothing special. */
const RUN = 3

/** The team that had won the points right before this rally, and how many in a row. */
function runBefore({ rallies }: CoachMatchState['match'], rally: CoachRally) {
  const before = rallies
    .filter(
      item =>
        item.display_set_number === rally.display_set_number &&
        item.display_ordinal < rally.display_ordinal &&
        !item.not_played,
    )
    .toSorted((a, b) => b.display_ordinal - a.display_ordinal)
  const team = before[0]?.scoring_team_id
  if (!team || before[0]!.missed_point_team_id) return null
  const end = before.findIndex(
    (item, index) => item.scoring_team_id !== team || (index > 0 && item.missed_point_team_id),
  )
  return { team, points: end < 0 ? before.length : end }
}

/** What stands behind the two halves in the 3D hall while a rally is played: only sure figures. */
export function hallSigns(
  match: CoachMatchState['match'],
  rally: CoachRally | null | undefined,
): { left: HallSign; right: HallSign } | null {
  if (!rally) return null
  const score = stageScore(match, rally, false)
  if (!score) return null
  const run = runBefore(match, rally)
  const sign = (side: 'home' | 'away'): HallSign => {
    const { team, sets } = score[side]
    const notes = [`局數 ${sets}`]
    if (run && run.team === team.id && run.points >= RUN) notes.push(`連得 ${run.points} 分`)
    return { name: team.name, note: notes.join('　') }
  }
  const swapped = rally.submission.left_team_id === score.away.team.id
  return swapped
    ? { left: sign('away'), right: sign('home') }
    : { left: sign('home'), right: sign('away') }
}
