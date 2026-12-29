import type { CoachRally, RallyPoint } from '~/lib/coach/coachDomain'
import type { PointCheck } from './pointCheck'

/** Something about a rally the system is not sure of. A person answers it once and for all. */
export interface Doubt {
  text: string
  /** What holds now: to say yes gives this point by hand, so nothing works it out again. */
  yes: RallyPoint | null
  /** The whole question and its two answers, where the reason is worth telling. */
  ask?: PointCheck['ask']
}

export function doubtOf(rally: CoachRally, isNewest = false, check?: PointCheck): Doubt | null {
  const { analysis, scoring_court_side } = rally.submission
  const side =
    scoring_court_side === 'left' || scoring_court_side === 'right' ? scoring_court_side : null
  if (rally.processing_status === 'failed') return { text: '處理失敗', yes: null }
  if (analysis?.status !== 'completed' || rally.point_by_hand) return null
  if (rally.not_played) return { text: '練習或空檔', yes: 'pause' }
  if (!analysis.contact_count) return { text: '沒抓到擊球', yes: side ?? 'pause' }
  if (check?.state === 'conflict') return { text: check.text, yes: side, ask: check.ask }
  if (rally.scoring_basis === 'team_activity') return { text: '不太確定誰得分', yes: side }
  // It waits for the next serve, and that rally is not analysed yet: nothing to ask so far.
  if (rally.work) return null
  if (!side && !isNewest) return { text: check?.text ?? '不知道誰得分', yes: 'none' }
  return null
}

/** How a rally is called; a piece that does not count has no number. */
export const rallyName = (rally: CoachRally) =>
  rally.not_played ? '不算分的片段' : `第 ${rally.display_ordinal} 球`

const startOf = (rally: CoachRally) =>
  Number(rally.submission.clip?.start_capture_time_us ?? rally.submission.end_capture_time_us ?? 0)
const byPlace = (left: CoachRally, right: CoachRally) =>
  left.display_set_number - right.display_set_number ||
  left.display_ordinal - right.display_ordinal ||
  startOf(left) - startOf(right)

type Checks = ReadonlyMap<string, PointCheck>
/** What does not count is no doubt about the score; it has a list of its own. */
export function doubtsOf(rallies: readonly CoachRally[], checks?: Checks): Map<string, Doubt> {
  const ordered = rallies.toSorted(byPlace)
  const newest = ordered.at(-1)?.id
  return new Map(
    ordered.flatMap(rally => {
      const doubt = rally.not_played
        ? null
        : doubtOf(rally, rally.id === newest, checks?.get(rally.id))
      return doubt ? [[rally.id, doubt] as const] : []
    }),
  )
}
export const reviewReasons = (rallies: readonly CoachRally[], checks?: Checks) =>
  new Map([...doubtsOf(rallies, checks)].map(([id, doubt]) => [id, doubt.text]))

/** The next rally to look at after this one; it starts over at the end. */
export function nextToReview(
  rallies: readonly CoachRally[],
  currentId: string | null,
  checks?: Checks,
) {
  const doubts = doubtsOf(rallies, checks)
  const ordered = rallies.toSorted(byPlace)
  const at = ordered.findIndex(rally => rally.id === currentId)
  return (
    [...ordered.slice(at + 1), ...ordered.slice(0, Math.max(0, at))].find(rally =>
      doubts.has(rally.id),
    ) ?? null
  )
}

/** The answers to a doubt in words, the one that holds now first. */
export function doubtAnswers(rally: CoachRally, doubt: Doubt, nameOf: (teamId: string) => string) {
  const words: Record<RallyPoint, string> = {
    left: `${nameOf(rally.submission.left_team_id)} 得分`,
    right: `${nameOf(rally.submission.right_team_id)} 得分`,
    none: '沒人得分',
    pause: '不是比賽',
  }
  if (doubt.ask && (doubt.yes === 'left' || doubt.yes === 'right')) {
    words[doubt.yes] = doubt.ask.yes
    words[doubt.yes === 'left' ? 'right' : 'left'] = doubt.ask.no
  }
  return (['left', 'right', 'none', 'pause'] as const)
    .map(point => ({ point, label: words[point], yes: point === doubt.yes }))
    .toSorted((left, right) => Number(right.yes) - Number(left.yes))
}

/** What decided the point, in words. */
export const POINT_BASIS: Record<string, string> = {
  next_serve: '看下一球由誰發球',
  set_point: '整局比分對得上',
  team_activity: '線索不夠，從整局比分推算',
}

export function pointSource(rally: CoachRally) {
  if (rally.point_by_hand) return '人確認過'
  if (!rally.submission.scoring_court_side) return ''
  if (!rally.scoring_basis) return '人確認過'
  return POINT_BASIS[rally.scoring_basis] ?? '自動'
}
