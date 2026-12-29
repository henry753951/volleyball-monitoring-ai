import { isLiveCaptureSource } from '~/lib/media/mediaTimeline'
import type { CaptureSession } from '~/lib/app/coreDomain'

export type CoachMatchStatusKind =
  | 'live'
  | 'lost'
  | 'processing'
  | 'planned'
  | 'finished'
  | 'failed'
  | 'archived'

export interface CoachMatchStatusPresentation {
  kind: CoachMatchStatusKind
  label: string
  /** What the coach should know as well; otherwise the date is shown there. */
  line?: string
}

type StatusCapture = Pick<
  CaptureSession,
  'status' | 'health' | 'sourceKind' | 'startedAt' | 'endedAt'
>
type StatusMatch = { status: string; captureSessions?: readonly StatusCapture[] }

function captureTime(value: { startedAt: string | null; endedAt: string | null }) {
  return Date.parse(value.startedAt ?? value.endedAt ?? '') || 0
}

/** `played` says that there are points; such a match can be looked at even if its video failed. */
export function coachMatchStatus(match: StatusMatch, played = false): CoachMatchStatusPresentation {
  const captures = [...(match.captureSessions ?? [])].sort(
    (left, right) => captureTime(right) - captureTime(left),
  )
  const active = captures.find(capture => capture.status.toLowerCase() === 'live')
  if (active) {
    // An imported file is also "live" while it is read in.
    if (!isLiveCaptureSource(active.sourceKind)) return { kind: 'processing', label: '處理中' }
    return active.health.toLowerCase() === 'healthy'
      ? { kind: 'live', label: '直播中' }
      : { kind: 'lost', label: '訊號中斷', line: '重新連接中' }
  }
  if (captures.some(capture => ['starting', 'stopping'].includes(capture.status.toLowerCase())))
    return { kind: 'processing', label: '處理中' }

  const status = match.status.toLowerCase()
  if (status === 'archived') return { kind: 'archived', label: '已封存' }
  if (
    status === 'finished' ||
    captures.some(capture => capture.status.toLowerCase() === 'finished')
  )
    return { kind: 'finished', label: '已結束' }
  if (captures[0]?.status.toLowerCase() === 'failed')
    return played
      ? { kind: 'finished', label: '已結束', line: '影片不完整' }
      : { kind: 'failed', label: '影片失敗', line: '到場次設定重試' }
  return status === 'planned'
    ? { kind: 'planned', label: '未開始' }
    : { kind: 'planned', label: '等待影片' }
}
