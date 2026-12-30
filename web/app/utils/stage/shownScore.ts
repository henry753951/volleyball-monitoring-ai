import type { CoachMatchState } from '~/lib/coach/coachDomain'
import type { ShownScore } from '~/lib/stage/stageLink'
import { stageSets, stageTeams } from './stagePresentation'

type Match = CoachMatchState['match']

/** The match as the big screen tells it. What was counted stays as it is everywhere else. */
export function withShownScore(match: Match, score: ShownScore | null): Match {
  const teams = stageTeams(match)
  if (!score || !teams) return match
  const added = new Map(score.sets.map(set => [set.number, set]))
  const shift = (points: number, by: number) => Math.max(0, points + by)
  return {
    ...match,
    sets: match.sets.map(set => {
      const more = added.get(set.set_number)
      if (!more) return set
      const turned = set.side_assignment?.right_team_id === teams.home.id
      return {
        ...set,
        left_score: shift(set.left_score, turned ? more.away : more.home),
        right_score: shift(set.right_score, turned ? more.home : more.away),
      }
    }),
    rallies: match.rallies.map(rally => {
      const more = added.get(rally.display_set_number)
      if (!more || rally.display_ordinal < more.from) return rally
      const turned = rally.submission.left_team_id !== teams.home.id
      return {
        ...rally,
        left_score_after: shift(rally.left_score_after, turned ? more.away : more.home),
        right_score_after: shift(rally.right_score_after, turned ? more.home : more.away),
      }
    }),
  }
}

/** The score as it should read, kept as the difference to what was counted. */
export function shownScoreOf(
  match: Match,
  before: ShownScore | null,
  wanted: { number: number; home: number; away: number },
): ShownScore | null {
  const counted = stageSets(match).find(set => set.number === wanted.number)
  if (!counted) return before
  const last = Math.max(
    1,
    ...match.rallies
      .filter(rally => rally.display_set_number === wanted.number && !rally.not_played)
      .map(rally => rally.display_ordinal),
  )
  const [home, away] = [wanted.home - counted.home, wanted.away - counted.away]
  const sets = [
    ...(before?.sets.filter(set => set.number !== wanted.number) ?? []),
    ...(home || away ? [{ number: wanted.number, home, away, from: last }] : []),
  ].toSorted((left, right) => left.number - right.number)
  return sets.length ? { sets } : null
}
