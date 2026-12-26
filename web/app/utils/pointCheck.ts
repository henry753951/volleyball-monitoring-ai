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
  const name = (id: string) => (id === teams.home.id ? teams.home.name : teams.away.name)
  const other = (id: string) => (id === teams.home.id ? teams.away.name : teams.home.name)
  const byRally = new Map(landings.map(landing => [landing.rally_id, landing]))
  return new Map(
    match.rallies.flatMap((rally): [string, PointCheck][] => {
      if (rally.not_played) return []
      const landing = byRally.get(rally.id)
      if (!landing) return [[rally.id, { state: 'none', text: '沒看到球落地，沒有其他依據' }]]
      const winner = landing.winner_team_id
      const where =
        landing.place === 'in'
          ? `球落在 ${other(winner)} 場內`
          : `球出界，最後碰到的是 ${other(winner)}`
      const point = rally.scoring_team_id
      if (!point)
        return [[rally.id, { state: 'none', text: `${where}，像是 ${name(winner)} 得分` }]]
      return point === winner
        ? [[rally.id, { state: 'agree', text: `落點一致：${where}` }]]
        : [
            [
              rally.id,
              { state: 'conflict', text: `落點不一致：${where}，像是 ${name(winner)} 得分` },
            ],
          ]
    }),
  )
}
