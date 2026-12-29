import type { ReplayContactEvent } from '~/lib/coach/coachDomain'
import { hitColor } from '../replay/hitColors'
import { replayBallEventKindKey } from '../replay/replayBallEventPresentation'

export type CoachActionOutcome = 'won' | 'lost' | 'unknown'
export type CoachCourtSide = 'left' | 'right'

export interface CoachPlayerActionEvent {
  id: string
  rallyId: string
  setNumber: number
  rallyOrdinal: number
  analysisRunId: string
  trackId: number
  anchorTimeUs: string
  contactId?: string | null
  actionKey: string
  actionLabel: string
  actionConfidence: number | null
  resultKey: NonNullable<ReplayContactEvent['ball_event']>['result']
  routeStart: { x: number; y: number } | null
  routeEnd: { x: number; y: number } | null
  courtSide: CoachCourtSide | null
  outcome: CoachActionOutcome
}

export type CoachBallType =
  | 'hit'
  | 'spike'
  | 'serve'
  | 'serve_receive'
  | 'spike_receive'
  | 'receive'
  | 'set'
  | 'block'

const COACH_BALL_TYPE_LABELS: Record<CoachBallType, string> = {
  hit: '擊球',
  spike: '殺球',
  serve: '發球',
  serve_receive: '接發',
  spike_receive: '接殺',
  receive: '接球',
  set: '舉球',
  block: '攔網',
}

const ACTION_TRANSLATIONS: Record<string, string> = {
  attack: '殺球',
  attacking: '殺球',
  spike: '殺球',
  spiking: '殺球',
  reception: '接球',
  receive: '接球',
  receiving: '接球',
  serve_receive: '接發',
  spike_receive: '接殺',
  dig: '接球',
  digging: '接球',
  defense: '接球',
  defensive: '接球',
  set: '舉球',
  setting: '舉球',
  serve: '發球',
  serving: '發球',
  block: '攔網',
  blocking: '攔網',
  standing: '站立',
  contact: '擊球',
}

export function coachBallType(
  events: ReplayContactEvent[],
  event: ReplayContactEvent,
): { key: CoachBallType; label: string } {
  const semanticKey = replayBallEventKindKey(events, event)
  const key: CoachBallType = semanticKey === 'contact' ? 'hit' : semanticKey
  return { key, label: COACH_BALL_TYPE_LABELS[key] }
}

function actionRecord(value: unknown) {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

export function actionName(value: unknown) {
  if (typeof value === 'string') return value.trim() || null
  const record = actionRecord(value)
  return typeof record?.label === 'string' && record.label.trim() ? record.label.trim() : null
}

export function actionConfidence(value: unknown) {
  const confidence = actionRecord(value)?.confidence
  return typeof confidence === 'number' && Number.isFinite(confidence) ? confidence : null
}

export function actionKey(value: unknown) {
  return (
    actionName(value)
      ?.toLocaleLowerCase()
      .replaceAll(/[^\p{L}\p{N}]+/gu, '_')
      .replace(/^_+|_+$/g, '') || 'unknown'
  )
}

export function actionDisplayLabel(value: unknown) {
  const name = actionName(value)
  if (!name) return '未分類'
  return ACTION_TRANSLATIONS[actionKey(name)] ?? name
}

/** One palette for lists, court, timeline and overlay: utils/hitColors.ts. */
export function actionColor(key: string) {
  return hitColor(key)
}

export function formatActionTime(anchorTimeUs: string) {
  if (!/^\d+$/.test(anchorTimeUs)) return '0:00.0'
  const tenths = Number(BigInt(anchorTimeUs) / 100_000n)
  const seconds = Math.floor(tenths / 10)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${tenths % 10}`
}
