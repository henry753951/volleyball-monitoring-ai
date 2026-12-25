import type { CoachRally } from '~/lib/coachDomain'

/** Why a person should look at a rally the AI made; null when there is nothing to do. */
export function reviewReason(rally: CoachRally, isNewest = false): string | null {
  const { analysis, scoring_court_side: side } = rally.submission
  if (rally.processing_status === 'failed') return '處理失敗'
  if (analysis?.status !== 'completed') return null
  if (rally.not_played) return '像是練習或空檔，不算分'
  if (!analysis.contact_count) return '沒抓到擊球'
  if (rally.scoring_basis === 'team_activity') return '看不到誰發下一球，是看球員慶祝判的'
  // The newest rally waits for the next serve; that is not a fault.
  if (!side && !rally.point_by_hand && !isNewest) return '不知道誰得分'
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

/** What decided the point, in words. */
export const POINT_BASIS: Record<string, string> = {
  next_serve: '看下一球由誰發球',
  set_point: '打完就換邊，只有這隊差一分',
  team_activity: '看哪隊在慶祝',
}

export function pointSource(rally: CoachRally) {
  if (rally.point_by_hand) return '人工改的'
  if (!rally.submission.scoring_court_side) return ''
  if (!rally.scoring_basis) return '人工改的'
  return POINT_BASIS[rally.scoring_basis] ?? '自動'
}
