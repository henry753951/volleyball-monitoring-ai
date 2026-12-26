import type { BallLanding, CoachMatchState } from '~/lib/coachDomain'
import { stageTeams } from './stagePresentation'

/** Whether where the ball came down tells the same winner as the next serve does. */
export interface PointCheck {
  state: 'agree' | 'conflict' | 'none'
  text: string
}

export function pointChecks(
  match: CoachMatchState['match'],
  landings: readonly BallLanding[],
): Map<string, PointCheck> {
  const teams = stageTeams(match)
  if (!teams) return new Map()
  const other = (id: string) => {
    const team = id === teams.home.id ? teams.away : teams.home
    return team.shortName || team.name
  }
  const byRally = new Map(landings.map(landing => [landing.rally_id, landing]))
  return new Map(
    match.rallies.flatMap((rally): [string, PointCheck][] => {
      if (rally.not_played) return []
      const landing = byRally.get(rally.id)
      if (!landing) return []
      const winner = landing.winner_team_id
      const where =
        landing.place === 'in' ? `球落在 ${other(winner)} 場內` : `${other(winner)} 打出界`
      const point = rally.scoring_team_id
      if (!point) return [[rally.id, { state: 'none', text: where }]]
      return point === winner
        ? [[rally.id, { state: 'agree', text: where }]]
        : [[rally.id, { state: 'conflict', text: where }]]
    }),
  )
}
