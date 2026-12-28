export const kinds = ['serving', 'digging', 'spiking'] as const
export type Kind = (typeof kinds)[number]
export const versions = ['original', 'updated'] as const
export type Version = (typeof versions)[number]
export const titles = { original: '原版', updated: '新版' }
export interface Prediction {
  rally: string
  run: string
  track: number | null
  initial: string | null
  final: string | null
  resolved: number | null
}
export interface ContactRow {
  set: number
  ordinal: number
  seq: number
  frame: number
  timeUs: number
  team: string | null
  jersey: string | null
  kind: Kind
  original: Prediction
  updated: Prediction
}
export interface Comparison {
  title: string
  originalId: string
  updatedId: string
  rows: ContactRow[]
  pdf: boolean
  excel: boolean
}
const labels: Record<string, string> = {
  serving: '發球',
  digging: '接球',
  spiking: '扣球',
  standing: '站立',
  moving: '移動',
  blocking: '攔網',
  setting: '舉球',
}
export const actionText = (key: string | null) => (key ? (labels[key] ?? key) : '未配到人')
export const categories = {
  all: '全部結果',
  different: '兩版不同',
  gained: '新版改對',
  lost: '新版改錯',
  bothWrong: '兩版都錯',
  bothRight: '兩版都對',
  overruled: '新版初判對、改錯',
}
export type Category = keyof typeof categories
export function includesContact(row: ContactRow, filter: Category) {
  const a = row.original.final === row.kind
  const b = row.updated.final === row.kind
  switch (filter) {
    case 'all':
      return true
    case 'different':
      return row.original.final !== row.updated.final
    case 'gained':
      return !a && b
    case 'lost':
      return a && !b
    case 'bothWrong':
      return !a && !b
    case 'bothRight':
      return a && b
    case 'overruled':
      return row.updated.initial === row.kind && !b
  }
}
export function score(rows: ContactRow[], version: Version) {
  const hits = rows.filter(row => row[version].final === row.kind).length
  return {
    hits,
    total: rows.length,
    rate: rows.length ? ((100 * hits) / rows.length).toFixed(1) + '%' : '—',
  }
}
export function locateContact(rows: ContactRow[], rally: unknown, seq: unknown) {
  return rows.find(row => row.updated.rally === rally && String(row.seq) === seq)
}
export function contactQuery(row: ContactRow) {
  return { rally: row.updated.rally, seq: String(row.seq) }
}
