import type { CoachMatchState } from '~/lib/coach/coachDomain'

/**
 * How far the score is known. A point is known once the next serve has been analysed, so while a
 * match is played the score is always a rally or more behind the picture.
 */
export function scoreProgress(match: CoachMatchState['match']) {
  const rallies = match.rallies.toSorted(
    (left, right) =>
      left.display_set_number - right.display_set_number ||
      left.display_ordinal - right.display_ordinal,
  )
  const last = rallies.at(-1)
  if (!last) return null
  const inSet = rallies.filter(rally => rally.display_set_number === last.display_set_number)
  const known = inSet.findLastIndex(rally => rally.scoring_team_id)
  const open = inSet.slice(known + 1)
  return {
    setNumber: last.display_set_number,
    /** The last rally of this set whose point is in the score; 0 for none. */
    upTo: inSet[known]?.display_ordinal ?? 0,
    open: open.map(rally => rally.display_ordinal),
    /** The last one is over and nobody has served since. */
    waits: open.at(-1)?.work?.step === 'serve',
    /** Rallies before that one that nobody got, so the score may be short. */
    unknown: inSet.slice(0, Math.max(0, known)).filter(rally => !rally.scoring_team_id).length,
    /** They are asked again when the set is over. */
    asksLater: inSet.slice(0, Math.max(0, known)).some(rally => rally.work?.step === 'set'),
  }
}

export function scoreProgressText(match: CoachMatchState['match']) {
  const progress = scoreProgress(match)
  if (!progress) return null
  const { upTo, open, unknown, waits, asksLater } = progress
  const first = open[0]
  const judged = upTo ? `比分算到第 ${upTo} 球` : ''
  const judging =
    first === undefined
      ? ''
      : `第 ${open.length > 1 ? `${first}–${open.at(-1)}` : first} 球${waits && open.length === 1 ? '等下一球發球' : '判定中'}`
  const missing = unknown ? `${unknown} 球${asksLater ? '整局打完再核對' : '不知道誰得分'}` : ''
  return [judged, judging, missing].filter(Boolean).join(' · ')
}

/** Analysis that still runs: how many rallies, and how long ago the oldest of them was played. */
export function analysisBacklog(match: CoachMatchState['match'], now: number) {
  const starts = new Map(match.captures.map(item => [item.id, Date.parse(item.started_at ?? '')]))
  const live = match.captures.find(item => item.status === 'live')
  const origin = live ? starts.get(live.id) : undefined
  const open = match.rallies.filter(
    rally =>
      !['completed', 'failed'].includes(rally.submission.analysis?.status ?? '') &&
      rally.processing_status !== 'failed',
  )
  const ends = open.flatMap(rally => {
    const end = rally.submission.end_capture_time_us
    return end ? [Number(end) / 1_000] : []
  })
  const behind =
    origin !== undefined && Number.isFinite(origin) && ends.length
      ? Math.round((now - origin - Math.min(...ends)) / 1_000)
      : null
  return {
    rallies: open.length,
    behindS:
      open.length === 0 ? 0 : behind !== null && behind >= 0 && behind < 7_200 ? behind : null,
  }
}
