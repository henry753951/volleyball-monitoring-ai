import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import type { ScoutFields, ScoutRow } from './scouting'

export const actorFields = ['receiverId', 'setterId', 'targetId', 'attackerId'] as const
export const scoutLabels = {
  teamId: '接發隊',
  receiverId: '接發的人',
  setterId: '舉球的人',
  targetId: '舉給誰',
  attackerId: '攻擊的人',
  quality: '接發品質',
  receiveType: '接發球種',
  rotation: '輪次',
  occurrence: '第幾次出現',
  lineup: '場上六人',
  organization: '進攻組織',
  hasReception: '接發',
  hasSet: '舉球',
  hasAttack: '攻擊',
  attackPosition: '起攻位置',
  attackType: '攻擊球種',
  landing: '落點',
  result: '攻擊結果',
  ruleVersion: '規則版本',
  notes: '備註',
} satisfies Record<keyof ScoutFields, string>
export const organizationName = (value: string | null) =>
  value === 'normal' ? '一般' : value === 'repair' ? '修正' : '沒有記錄'
export const fraction = (ratio: number) =>
  (ratio * 100).toLocaleString('zh-TW', { maximumFractionDigits: 1 }) + '%'
export const clockText = (seconds: number | null) =>
  seconds == null
    ? '—'
    : Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
export function scoutRoster(analytics: CoachMatchAnalytics | null) {
  const players = new Map(analytics?.players.map(p => [p.roster_entry_id, p]))
  function player(id: string | null, full = false) {
    const p = id ? players.get(id) : undefined
    return p
      ? [p.jersey_number ? p.jersey_number + ' 號' : '', full || !p.jersey_number ? p.name : '']
          .filter(Boolean)
          .join(' ') || '未具名'
      : id
        ? '名單已變更'
        : '看不出是誰'
  }
  return { players, player }
}
export function scoutLineup(row: ScoutRow, player: (id: string | null) => string) {
  return row.lineup.map(id => (id ? player(id).replace(/ 號$/, '') : '–')).join(' / ')
}
export function confirmedPass(row: ScoutRow) {
  return (
    row.sources.setterId === 'manual' &&
    row.sources.targetId === 'manual' &&
    !!row.setterId &&
    !!row.targetId
  )
}
