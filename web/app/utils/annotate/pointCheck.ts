import type { BallLanding, CoachMatchState } from '~/lib/coach/coachDomain'
import { stageTeams } from '../stage/stagePresentation'

/** Whether where the ball came down tells the same winner as the next serve does. */
export interface PointCheck {
  state: 'agree' | 'conflict' | 'none'
  text: string
  /** For a conflict: what was probably seen wrong, and the two answers in the same words. */
  ask?: { question: string; yes: string; no: string }
}

/**
 * The point stands: the next serve is the stronger sign. So the place of the ball is what was
 * probably seen wrong, and that is the question.
 */
function conflict(
  place: BallLanding['place'],
  scorer: string,
  loser: string,
  basis: string | null | undefined,
): PointCheck {
  const sure =
    basis === 'next_serve'
      ? `下一球由 ${scorer} 發球，所以這分給 ${scorer}。`
      : `這分給 ${scorer}。`
  return place === 'in'
    ? {
        state: 'conflict',
        text: '可能是出界',
        ask: {
          question: `${sure}AI 看到球落在 ${scorer} 場內，可能是看錯，其實出界？`,
          yes: `對，出界，${scorer} 得分`,
          no: `真的在場內，${loser} 得分`,
        },
      }
    : {
        state: 'conflict',
        text: '可能沒出界',
        ask: {
          question: `${sure}AI 看到 ${scorer} 把球打出界，可能是看錯，其實在場內？`,
          yes: `對，沒出界，${scorer} 得分`,
          no: `真的出界，${loser} 得分`,
        },
      }
}

export function pointChecks(
  match: CoachMatchState['match'],
  landings: readonly BallLanding[],
): Map<string, PointCheck> {
  const teams = stageTeams(match)
  if (!teams) return new Map()
  const called = (team: { shortName?: string | null; name: string }) => team.shortName || team.name
  const other = (id: string) => called(id === teams.home.id ? teams.away : teams.home)
  const name = (id: string) => called(id === teams.home.id ? teams.home : teams.away)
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
        : [[rally.id, conflict(landing.place, name(point), name(winner), rally.scoring_basis)]]
    }),
  )
}
