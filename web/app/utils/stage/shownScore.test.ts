import { expect, it } from 'vitest'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { parseShownScore } from '~/lib/stage/stageLink'
import { shownScoreOf, withShownScore } from './shownScore'
import { stageScore, stageSets } from './stagePresentation'

type Match = CoachMatchState['match']
const teams = [
  { id: 'a', name: 'A' },
  { id: 'b', name: 'B' },
]
/** Set 1 with A on the left, set 2 with A on the right. */
const match = {
  teams,
  sets: [
    [1, 'a', 'b', 24, 18],
    [2, 'b', 'a', 3, 4],
  ].map(([number, left, right, left_score, right_score]) => ({
    set_number: number,
    status: 'live',
    left_score,
    right_score,
    winning_team_id: null,
    side_assignment: { id: `${number}`, left_team_id: left, right_team_id: right },
  })),
  rallies: [
    {
      id: 'r6',
      display_set_number: 2,
      display_ordinal: 6,
      left_score_after: 2,
      right_score_after: 4,
    },
    {
      id: 'r7',
      display_set_number: 2,
      display_ordinal: 7,
      left_score_after: 3,
      right_score_after: 4,
    },
  ].map(rally => ({ ...rally, submission: { left_team_id: 'b', right_team_id: 'a' } })),
} as unknown as Match

it('shows the score that was typed in and counts on from there', () => {
  let score = shownScoreOf(match, null, { number: 1, home: 25, away: 18 })
  score = shownScoreOf(match, score, { number: 2, home: 5, away: 3 })
  const shown = withShownScore(match, score)
  expect(stageSets(shown)).toMatchObject([
    { home: 25, away: 18, winner: 'home' },
    { home: 5, away: 3, winner: null },
  ])
  expect(stageScore(shown, shown.rallies[1]!)).toMatchObject({
    home: { points: 5 },
    away: { points: 3 },
  })
  // A rally before the correction keeps its score, and one after it goes on from the new one.
  expect(stageScore(shown, shown.rallies[0]!)).toMatchObject({ home: { points: 4 } })
  const later = structuredClone(match)
  later.sets[1]!.right_score = 5
  expect(stageSets(withShownScore(later, score))[1]).toMatchObject({ home: 6, away: 3 })
  // What was counted is not touched.
  expect(stageSets(match)[0]).toMatchObject({ home: 24 })
})

it('is over when the typed score is the counted one', () => {
  const score = shownScoreOf(match, null, { number: 1, home: 25, away: 18 })
  expect(shownScoreOf(match, score, { number: 1, home: 24, away: 18 })).toBeNull()
  expect(withShownScore(match, null)).toBe(match)
})

it('reads only what it can show', () => {
  const sets = [{ number: 1, home: 1, away: -2, from: 3 }]
  expect(parseShownScore({ sets })).toEqual({ sets })
  for (const wrong of [
    null,
    {},
    { sets: [] },
    { sets: [{ number: 1, home: 0.5, away: 0, from: 1 }] },
  ])
    expect(parseShownScore(wrong)).toBeNull()
})
