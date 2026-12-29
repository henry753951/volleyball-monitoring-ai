import type { CaptureSession } from '~/lib/app/coreDomain'
import { isLiveCaptureSource } from '~/lib/media/mediaTimeline'
import { activeWork, type StreamSnapshot } from '~/lib/match/operationsMonitor'
import { matchListRows, type MatchListRow } from './matchList'
import { currentCapture, standsStill } from './setupProgress'

type ListedMatch = Parameters<typeof matchListRows>[0][number] & {
  readonly captureSessions?: readonly Pick<
    CaptureSession,
    'id' | 'status' | 'health' | 'sourceKind' | 'startedAt' | 'endedAt'
  >[]
}
export type RunKind = 'live' | 'lost' | 'reading' | 'analysing' | 'failed' | 'waiting' | 'done'
export interface RunState {
  kind: RunKind
  /** One word for what happens now. */
  label: string
  /** What to know about it; otherwise the date is shown there. */
  line?: string
}
export interface RunRow extends MatchListRow {
  now: RunState
  /** Rallies still arrive or are worked on, so their numbers move. */
  busy: boolean
}

/** How much of a film can be played already, 0 to 100. */
export function readPercent(stream: StreamSnapshot | null | undefined) {
  const total = Number(stream?.sourceDurationUs ?? 0)
  const read = Number(stream?.program?.indexedDurationUs ?? 0)
  return total > 0 ? Math.min(100, Math.floor((read / total) * 100)) : null
}

export function runState(
  match: Pick<ListedMatch, 'captureSessions'>,
  facts: { played: boolean; working: boolean; stream?: StreamSnapshot | null; now: number },
): RunState {
  const capture = currentCapture(match.captureSessions ?? [])
  const { stream, now } = facts
  if (!capture) return { kind: 'waiting', label: '等來源', line: '還沒有影片' }
  const status = capture.status.toUpperCase()
  const live = isLiveCaptureSource(capture.sourceKind)
  if (status === 'FAILED')
    return facts.played
      ? { kind: 'done', label: '完成', line: '影片不完整' }
      : { kind: 'failed', label: '出錯', line: live ? '直播收不到' : '影片讀不進來' }
  if (status === 'FINISHED') {
    if (facts.working) return { kind: 'analysing', label: '分析中' }
    // Given up before anybody streamed.
    return live && !capture.startedAt
      ? { kind: 'waiting', label: '等來源', line: '還沒有影片' }
      : { kind: 'done', label: '完成' }
  }
  if (live && status !== 'STOPPING') {
    if (status === 'STARTING' || !capture.startedAt)
      return { kind: 'waiting', label: '等來源', line: '等直播開始' }
    return capture.health.toUpperCase() === 'OFFLINE'
      ? { kind: 'lost', label: '畫面斷了', line: '等直播回來' }
      : { kind: 'live', label: '直播中' }
  }
  if (status === 'STOPPING' && standsStill(stream?.completionRequestedAt ?? capture.startedAt, now))
    return { kind: 'failed', label: '出錯', line: live ? '收尾停住了' : '讀影片停住了' }
  if (live) return { kind: 'reading', label: '收尾中', line: '收好最後一球' }
  const percent = readPercent(stream)
  return { kind: 'reading', label: percent === null ? '讀影片' : `讀影片 ${percent}%` }
}

const ORDER: Record<RunKind, number> = {
  live: 0,
  lost: 0,
  reading: 1,
  analysing: 1,
  failed: 2,
  waiting: 3,
  done: 4,
}

/** Every match with what happens now: live first, then what is worked on, then what needs a hand. */
export function runRows(
  matches: readonly ListedMatch[],
  streams: readonly StreamSnapshot[],
  work: readonly { matchId: string | null; status: string }[],
  now = Date.now(),
): RunRow[] {
  const captures = new Map(
    matches.map(match => [match.id, currentCapture(match.captureSessions ?? [])?.id]),
  )
  const byId = new Map(matches.map(match => [match.id, match]))
  const stream = new Map(streams.map(item => [item.captureSessionId, item]))
  const working = new Set(activeWork(work).map(item => item.matchId))
  return matchListRows(matches, now)
    .map(row => {
      const state = runState(byId.get(row.id)!, {
        played: row.sides.some(side => side.points.length > 0),
        working: working.has(row.id),
        stream: stream.get(captures.get(row.id) ?? ''),
        now,
      })
      return {
        ...row,
        now: state,
        busy: ['live', 'lost', 'reading', 'analysing'].includes(state.kind),
      }
    })
    .toSorted((left, right) => ORDER[left.now.kind] - ORDER[right.now.kind])
}
