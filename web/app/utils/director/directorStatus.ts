import type { CoachMatchState } from '~/lib/coach/coachDomain'
import type { NetLevel } from '~/lib/app/netHealth'
import type { ReadState } from '~/lib/app/readState'
import { sameScene, type StageHealth, type StageScene } from '~/lib/stage/stageLink'
import { STAGE_LEVEL } from '../stage/stageLevel'

/** What the director reads about the machine and the line. Only measured values; `—` is unknown. */
export const UNKNOWN = '—'

const known = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && Number.isFinite(value)

export const showCount = (value: number | null | undefined) =>
  known(value) ? String(Math.round(value)) : UNKNOWN
export const showDurationSeconds = (value: number | null | undefined) =>
  known(value) ? `${value.toFixed(1)} 秒` : UNKNOWN
export const showTime = (value: number | null | undefined) =>
  known(value)
    ? new Date(value).toLocaleTimeString('zh-TW', { hour12: false, timeZone: 'Asia/Taipei' })
    : UNKNOWN
export const showMs = (value: number | null | undefined) =>
  known(value) ? `${Math.round(value)} ms` : UNKNOWN
export const showMbps = (kbps: number | null | undefined) =>
  known(kbps) ? `${(kbps / 1_000).toFixed(kbps < 9_950 ? 1 : 0)} Mbps` : UNKNOWN
export const showShare = (value: number) => `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`
export function showAge(ms: number | null | undefined) {
  if (!known(ms)) return UNKNOWN
  if (ms < 2_000) return '剛剛'
  return ms < 60_000 ? `${Math.floor(ms / 1_000)} 秒前` : `${Math.floor(ms / 60_000)} 分鐘前`
}

const STALE_HEALTH_MS = 4_000
/** Figures of a big screen that stopped reporting are no longer true. */
export function currentHealth(health: StageHealth | null, now: number): StageHealth | null {
  return health && now - health.at < STALE_HEALTH_MS ? health : null
}

export type NextClipState = 'none' | 'checking' | 'loading' | 'ready' | 'failed'
export interface NextClip {
  state: NextClipState
  progress: number
}
const NO_CLIP: NextClip = { state: 'none', progress: 0 }

/** Whether the scene that was chosen can go on air at once. The big screen knows it best. */
export function nextClip(facts: {
  scene: StageScene
  pickedAt: number
  connected: boolean
  air: StageScene | null
  health: StageHealth | null
  failed: StageScene | null
  /** The clip on this device. */
  stored: { state: string; progress: number } | null
}): NextClip {
  const { scene, health } = facts
  if (scene.kind !== 'rally' && scene.kind !== 'reel') return NO_CLIP
  if (facts.failed && sameScene(facts.failed, scene)) return { state: 'failed', progress: 0 }
  if (facts.air && sameScene(facts.air, scene)) return NO_CLIP
  if (facts.connected && health) {
    // A report from before the choice is about the clip before.
    if (health.at < facts.pickedAt) return { state: 'checking', progress: 0 }
    if (health.clipState !== 'none')
      return { state: health.clipState, progress: health.clipProgress }
    return { state: 'checking', progress: 0 }
  }
  const { stored } = facts
  return stored && stored.state !== 'idle'
    ? { state: stored.state as NextClipState, progress: stored.progress }
    : { state: 'checking', progress: 0 }
}

export function clipText(clip: NextClip) {
  switch (clip.state) {
    case 'ready':
      return '已載好'
    case 'loading':
      return `載入 ${showShare(clip.progress)}`
    case 'failed':
      return '讀不到'
    case 'checking':
      return '確認中'
    default:
      return UNKNOWN
  }
}

const WORK: Record<string, string> = {
  clip_queued: '等待剪輯',
  clipping: '剪輯中',
  ai_queued: '等待分析',
  ai_processing: '分析中',
  artifact_ingesting: '儲存結果',
  failed: '失敗',
}
export interface AnalysisJob {
  rallyId: string
  label: string
  state: string
  /** 0 to 1; null while the server does not report it. */
  progress: number | null
  failed: boolean
}
/** Rallies that are still being worked on, the newest first. */
export function analysisJobs(match: CoachMatchState['match']): AnalysisJob[] {
  return match.rallies
    .filter(rally => rally.processing_status in WORK)
    .toSorted(
      (left, right) =>
        right.display_set_number - left.display_set_number ||
        right.display_ordinal - left.display_ordinal,
    )
    .map(rally => {
      const progress = rally.submission.processing?.progress
      return {
        rallyId: rally.id,
        label: `第 ${rally.display_set_number} 局 第 ${rally.display_ordinal} 回合`,
        state: WORK[rally.processing_status]!,
        // Older workers report per cent.
        progress: known(progress) ? Math.min(1, progress > 1 ? progress / 100 : progress) : null,
        failed: rally.processing_status === 'failed',
      }
    })
}

export interface DeskFacts {
  connected: boolean
  unanswered: boolean
  health: StageHealth | null
  net: {
    online: boolean
    level: NetLevel
    rttMs: number | null
    downKbps: number | null
    dataAgeMs: number | null
  }
  /** What the server said to the last question about the match. */
  read: ReadState
  clip: NextClip
  jobs: readonly AnalysisJob[]
  /** How long ago the oldest rally without a result was played. */
  behindS?: number | null
}
export interface StatusItem {
  id: 'stage' | 'live' | 'net' | 'clip' | 'jobs'
  label: string
  text: string
  /** Something the operator should know now. */
  warn: boolean
}

const SLOW_FPS = 45
/** Of the 150 frames or more in 5 seconds; a few lost ones nobody sees. */
const MANY_DROPPED = 25
const LITTLE_BUFFER_S = 1
const OLD_DATA_MS = 45_000

type Said = Omit<StatusItem, 'id' | 'label'>
const NET_WORDS = {
  good: '良好',
  slow: '慢',
  bad: '很慢',
  offline: '沒有連線',
} as const

function stageItem({ connected, unanswered, health }: DeskFacts): Said {
  if (!connected) return { text: '未開啟', warn: false }
  if (unanswered) return { text: '沒有回應', warn: true }
  if (!health) return { text: '已開啟', warn: false }
  if (health.hidden) return { text: '視窗被蓋住或縮小', warn: true }
  if (health.level >= STAGE_LEVEL.noBoxes) return { text: '球員框已暫停：電腦忙', warn: true }
  const slow = known(health.fps) && health.fps < SLOW_FPS
  return slow || health.dropped > MANY_DROPPED
    ? { text: '不順', warn: true }
    : { text: '順暢', warn: false }
}
function liveItem({ health }: DeskFacts): Said | null {
  // The buffer of a clip runs out at its end; only that of a live stream says something.
  if (!health || !known(health.liveDelayS)) return null
  if (known(health.bufferS) && health.bufferS < LITTLE_BUFFER_S)
    return { text: `緩衝只剩 ${showDurationSeconds(health.bufferS)}`, warn: true }
  return { text: `延遲 ${showDurationSeconds(health.liveDelayS)}`, warn: false }
}
function netItem({ net, read }: DeskFacts): Said {
  if (read === 'ended') return { text: '登入已過期', warn: true }
  const word = NET_WORDS[net.level]
  if (net.level === 'offline')
    return {
      text: net.dataAgeMs === null ? word : `${word} · ${showAge(net.dataAgeMs)}的資料`,
      warn: true,
    }
  if (known(net.dataAgeMs) && net.dataAgeMs > OLD_DATA_MS)
    return { text: `${showAge(net.dataAgeMs)}的資料`, warn: true }
  return { text: word, warn: net.level === 'bad' }
}

/**
 * One line for the bar at the bottom of the desk, in words: the figures are in the panel. What has
 * nothing to say is left out, so that a problem stands out.
 */
export function deskStatus(facts: DeskFacts): StatusItem[] {
  const { clip } = facts
  const working = facts.jobs.filter(job => !job.failed).length
  const live = liveItem(facts)
  const items: StatusItem[] = [{ id: 'stage', label: '大螢幕', ...stageItem(facts) }]
  if (live) items.push({ id: 'live', label: '直播', ...live })
  items.push({ id: 'net', label: '網路', ...netItem(facts) })
  if (clip.state !== 'none')
    items.push({
      id: 'clip',
      label: '下一段',
      text: clipText(clip),
      warn: clip.state === 'failed' || clip.state === 'loading',
    })
  if (working)
    items.push({
      id: 'jobs',
      label: '分析',
      text: facts.behindS ? `${working} 球，落後 ${facts.behindS} 秒` : `${working} 球`,
      warn: false,
    })
  return items
}
