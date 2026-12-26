import type { CaptureSession } from '../lib/coreDomain'
import { isLiveCaptureSource } from '../lib/mediaTimeline'
import { isScanActive, type RallyScanState } from '../lib/rallyScan'
import type { FilmUpload } from '../composables/useUploads'

type Capture = Pick<
  CaptureSession,
  'id' | 'sourceKind' | 'status' | 'health' | 'startedAt' | 'sourceDurationUs' | 'timeline'
> & { endedAt?: string | null }
export interface SourceStep {
  state: 'none' | 'waiting' | 'running' | 'done' | 'failed'
  title: string
  line: string
  /** 0 to 1; null when nobody can tell. */
  share: number | null
  /** The end of the film never comes in; what came before is there. */
  cut?: boolean
}

export function sizeText(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const at = bytes > 0 ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4) : 0
  return `${(bytes / 1024 ** at).toFixed(at > 2 ? 1 : 0)} ${units[at]}`
}
export function timeText(seconds: number) {
  if (seconds < 60) return '不到 1 分鐘'
  const minutes = Math.round(seconds / 60)
  return minutes < 60
    ? `大約 ${minutes} 分鐘`
    : `大約 ${Math.floor(minutes / 60)} 小時${minutes % 60 ? ` ${minutes % 60} 分` : ''}`
}

/**
 * The last part of a film or stream is worked on for so long that it will not end any more. The
 * longest film so far took an hour and a half.
 */
const STANDS_STILL_MS = 3 * 60 * 60_000
export const standsStill = (since: string | null | undefined, now = Date.now()) =>
  now - (Date.parse(since ?? '') || now) > STANDS_STILL_MS

const NOTHING: SourceStep = {
  state: 'none',
  title: '還沒有影片',
  line: '選一種方式，之後的事會自己完成。',
  share: null,
}
const status = (capture: Pick<Capture, 'status'>) => capture.status.toUpperCase()
const ACTIVE = ['STARTING', 'LIVE', 'STOPPING']

/** The source of the match: what runs, else what came in, else what failed. */
export function currentCapture<T extends Pick<Capture, 'status'>>(captures: readonly T[]) {
  return (
    captures.find(item => ACTIVE.includes(status(item))) ??
    captures.findLast(item => status(item) !== 'FAILED') ??
    captures.at(-1) ??
    null
  )
}

/** How much of a film the server has read. */
function readShare(capture: Capture) {
  const total = Number(capture.sourceDurationUs ?? 0)
  const { timeline } = capture
  const at = Number(timeline?.ingestFrontierCaptureTimeUs ?? timeline?.liveEdgeCaptureTimeUs ?? 0)
  return total > 0
    ? Math.min(1, Math.max(0, (at - Number(timeline?.captureStartTimeUs ?? 0)) / total))
    : null
}

function uploadStep(upload: FilmUpload): SourceStep | null {
  if (upload.state === 'received') return null
  if (upload.state === 'failed')
    return {
      state: 'failed',
      title: '影片沒有傳完',
      line: upload.error ?? '連線中斷了。',
      share: null,
    }
  if (upload.state === 'stopped')
    return { state: 'failed', title: '已取消上傳', line: '影片沒有傳上來。', share: null }
  const share = upload.total ? upload.sent / upload.total : 0
  if (share >= 1)
    return { state: 'running', title: '影片傳完了', line: '伺服器正在收下影片。', share: 1 }
  const left = upload.secondsLeft === null ? '' : `，還要${timeText(upload.secondsLeft)}`
  return {
    state: 'running',
    title: `影片傳上來 ${Math.floor(share * 100)}%`,
    line: `${sizeText(upload.sent)}／${sizeText(upload.total)}${left}。可以去看別的頁面，但不要關掉這個分頁。`,
    share,
  }
}

/** Where the picture of the match stands, in words. */
export function sourceStep(upload: FilmUpload | null, capture: Capture | null): SourceStep {
  const sending = upload && uploadStep(upload)
  if (sending) return sending
  if (!capture)
    return upload
      ? { state: 'running', title: '影片傳完了', line: '馬上開始讀影片。', share: null }
      : NOTHING
  const now = status(capture)
  // Long after it broke, what matters is what came in before.
  const over = Boolean(capture.startedAt) && standsStill(capture.endedAt ?? capture.startedAt)
  if (isLiveCaptureSource(capture.sourceKind)) {
    // Given up before anybody streamed: the match is still without a film.
    if (now === 'FINISHED' && !capture.startedAt) return NOTHING
    if (now === 'FAILED')
      return {
        state: 'failed',
        title: '直播斷了',
        line: '伺服器收不到這個直播。',
        share: null,
        cut: over,
      }
    if (now === 'FINISHED')
      return { state: 'done', title: '錄影結束', line: '整場都收好了。', share: null }
    if (now === 'STOPPING')
      return { state: 'running', title: '正在結束錄影', line: '最後一球收好就完成。', share: null }
    if (now === 'STARTING' || !capture.startedAt)
      return capture.sourceKind.toLowerCase().startsWith('youtube')
        ? {
            state: 'waiting',
            title: '正在連接 YouTube',
            line: '通常一分鐘內會有畫面。',
            share: null,
          }
        : {
            state: 'waiting',
            title: '等你開始推流',
            line: '把下面的網址和金鑰貼到攝影機或電腦的推流程式。',
            share: null,
          }
    if (capture.health.toUpperCase() === 'OFFLINE')
      return {
        state: 'waiting',
        title: '畫面斷了',
        line: '請看攝影機和網路。重新推流就會接著錄。',
        share: null,
      }
    return { state: 'running', title: '收到畫面', line: '每一球都會自己找出來。', share: null }
  }
  if (now === 'FAILED')
    return {
      state: 'failed',
      title: '影片讀不進來',
      line: '可以再試一次，或換一個影片。',
      share: null,
      cut: over,
    }
  if (now === 'FINISHED')
    return { state: 'done', title: '影片讀完了', line: '接著分析每一球。', share: null }
  if (now === 'STOPPING' && standsStill(capture.startedAt))
    return {
      state: 'waiting',
      title: '讀影片停住了',
      line: '有一段一直讀不完。請刪掉這一場，再上傳一次。',
      share: null,
      cut: true,
    }
  const share = readShare(capture)
  return {
    state: 'running',
    title: share === null ? '正在讀影片' : `影片讀到 ${Math.floor(share * 100)}%`,
    line: '這個頁面可以關掉，會自己做完。',
    share,
  }
}

type Scan = RallyScanState | null | undefined
const SEARCH_BEGINS_WITHIN_MS = 10 * 60_000

/** Nobody looked at this film, or not at all of it: then a person can ask for it. */
export function canSearch(
  capture: (Pick<Capture, 'status' | 'timeline'> & { endedAt: string | null }) | null,
  scan: Scan,
  now = Date.now(),
) {
  if (!capture || scan === undefined || ACTIVE.includes(status(capture))) return false
  // A source that failed may still have left a part of the match.
  if (status(capture) === 'FAILED' && !capture.timeline?.availableRanges.length) return false
  if (scan === null) return now - (Date.parse(capture.endedAt ?? '') || 0) > SEARCH_BEGINS_WITHIN_MS
  return !isScanActive(scan) && (scan.status !== 'COMPLETED' || Boolean(scan.error_message))
}

/** The search for rallies, which begins by itself while the film arrives. */
function searchStep(source: SourceStep, found: number, scan: Scan, search: boolean) {
  const running = isScanActive(scan ?? null)
  // Asked for by a person: over the whole film, whatever became of its source.
  if (scan && running && !scan.live)
    return {
      state: 'running' as const,
      title: `正在找每一球 ${Math.floor(scan.progress * 100)}%`,
      line: '找到的會自己分析，你改過的都不會變。這個頁面可以關掉。',
      share: scan.progress,
    }
  const paused = Boolean(scan?.live && running && !scan.following)
  if (source.state === 'running' && paused)
    return { ...source, line: '現在沒有在找球，下面的「影片進來就自動找每一球」關著。' }
  if (source.state !== 'done') return null
  if (paused)
    return {
      state: 'waiting' as const,
      title: '沒有在找球',
      line: '打開下面的「影片進來就自動找每一球」，就會接著找。',
      share: null,
    }
  if (found) return null
  if (search)
    return {
      state: 'waiting' as const,
      title: scan ? '沒有找完每一球' : '還沒找過每一球',
      line: '按一下就會看完整場，找到的會自己分析。',
      share: null,
    }
  if (scan?.status === 'COMPLETED')
    return {
      state: 'done' as const,
      title: '沒有找到任何一球',
      line: '請看一下影片拍的是不是整個球場。',
      share: null,
    }
  return { ...source, title: '正在找每一球', line: '找到的會自己分析。', state: 'running' as const }
}

/** The last word when the picture is in: what is still worked on. */
export function analysisStep(
  source: SourceStep,
  found: number,
  ready: number,
  scan?: Scan,
  search = false,
): SourceStep {
  if (source.cut && found) {
    const rest = analysisStep({ ...source, state: 'done', cut: false }, found, ready, scan, search)
    return rest.state === 'done' ? { ...rest, line: '影片最後一段讀不到，前面的都在。' } : rest
  }
  const searching = searchStep(source, found, scan, search)
  if (searching) return searching
  if (source.state !== 'done') return source
  return ready < found
    ? {
        state: 'running',
        title: `正在分析，還有 ${found - ready} 球`,
        line: '這個頁面可以關掉，會自己做完。',
        share: ready / found,
      }
    : { state: 'done', title: '分析完了', line: '', share: null }
}
