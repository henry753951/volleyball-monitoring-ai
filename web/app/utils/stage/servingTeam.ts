import type { CoachMatchAnalytics, CoachRally } from '~/lib/coach/coachDomain'

const SERVE = new Set(['serve', 'serving'])
const RECEIVE = new Set(['receive', 'reception', 'pass'])

/**
 * The team that serves this rally: the end from which the ball was served, and who stood there. The
 * point before tells nothing sure, one may be missing. Null when the serve was not seen.
 */
export function servingTeam(analytics: CoachMatchAnalytics | null, rally: CoachRally | null) {
  if (!rally) return null
  const { left_team_id: left, right_team_id: right } = rally.submission
  const hits = (analytics?.action_events ?? [])
    .filter(hit => hit.rally_id === rally.id)
    .toSorted((a, b) => Number(a.anchor_time_us) - Number(b.anchor_time_us))
  const standing = (side: string | null) =>
    side?.toLowerCase() === 'left' ? left : side?.toLowerCase() === 'right' ? right : null
  const serve = hits.find(hit => SERVE.has(hit.action_key))
  if (serve) return standing(serve.court_side) ?? serve.team_id ?? null
  // Only the reception was seen: the ball came from the other end.
  const [first] = hits
  if (!first || !RECEIVE.has(first.action_key)) return null
  const received = standing(first.court_side)
  return received === left ? right : received === right ? left : null
}
