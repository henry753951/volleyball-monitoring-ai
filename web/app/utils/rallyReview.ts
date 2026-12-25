import type { CoachRally } from '~/lib/coachDomain'

/** Why a person should look at a rally the AI made; null when there is nothing to do. */
export function reviewReason(rally: CoachRally, isNewest = false): string | null {
  const { analysis, scoring_court_side: side } = rally.submission
  if (rally.processing_status === 'failed') return '處理失敗'
  if (analysis?.status !== 'completed') return null
  if (!analysis.contact_count) return '沒抓到擊球'
  if (rally.scoring_basis === 'team_activity') return '得分是推測的'
  // The newest rally waits for the next serve; that is not a fault.
  if (!side && !rally.point_by_hand && !isNewest) return '不知道誰得分'
  return null
}

const byPlace = (left: CoachRally, right: CoachRally) =>
  left.display_set_number - right.display_set_number || left.display_ordinal - right.display_ordinal

export function reviewReasons(rallies: readonly CoachRally[]) {
  const ordered = rallies.toSorted(byPlace)
  const newest = ordered.at(-1)?.id
  return new Map(
    ordered.flatMap(rally => {
      const reason = reviewReason(rally, rally.id === newest)
      return reason ? [[rally.id, reason] as const] : []
    }),
  )
}

/** The next rally to look at after this one; it starts over at the end. */
export function nextToReview(rallies: readonly CoachRally[], currentId: string | null) {
  const reasons = reviewReasons(rallies)
  const ordered = rallies.toSorted(byPlace)
  const at = ordered.findIndex(rally => rally.id === currentId)
  return (
    [...ordered.slice(at + 1), ...ordered.slice(0, Math.max(0, at))].find(rally =>
      reasons.has(rally.id),
    ) ?? null
  )
}

export function pointSource(rally: CoachRally) {
  if (rally.point_by_hand) return '人工改的'
  if (!rally.submission.scoring_court_side) return ''
  if (!rally.scoring_basis) return '人工改的'
  return rally.scoring_basis === 'team_activity' ? 'AI 推測' : 'AI 判斷'
}
