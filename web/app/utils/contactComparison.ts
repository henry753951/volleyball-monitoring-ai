export const kinds = ['serving', 'digging', 'spiking'] as const
export type Kind = (typeof kinds)[number]
export const versions = ['original', 'updated', 'revised'] as const
export type Version = (typeof versions)[number]
export const titles = { original: '原系統', updated: '修正前', revised: '修正後' }
export const pairs = {
  revision: ['updated', 'revised'],
  baseline: ['original', 'revised'],
  history: ['original', 'updated'],
} as const
export type Pair = (typeof pairs)[keyof typeof pairs]
export interface Verdict {
  track: number | null
  initial: string | null
  final: string | null
  resolved: number | null
}
export interface ContactBoxes {
  rally: string
  tracks: Record<string, [number, number, number, number, number][]>
}
export function revisedBox(boxes: ContactBoxes | undefined, row: ContactRow, frame: number) {
  if (!boxes || boxes.rally !== row.updated.rally || row.revised?.track == null) return
  const box = boxes.tracks[row.seq]?.find(b => b[0] === frame)
  if (!box) return
  const [, x, y, width, height] = box
  return { x, y, width, height }
}
export interface Prediction extends Verdict {
  rally: string
  run: string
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
  revised?: Verdict
  unweighted?: Pick<Verdict, 'initial' | 'final' | 'track'>
}
export interface Comparison {
  title: string
  originalId: string
  updatedId: string
  revision?: string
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
export const actionText = (key: string | null | undefined) =>
  key ? (labels[key] ?? key) : '未判定'
export const categories = {
  all: '全部結果',
  different: '兩版不同',
  gained: '改對',
  lost: '改錯',
  bothWrong: '兩版都錯',
  bothRight: '兩版都對',
  overruled: '投票對、最後改錯',
  weight: '細項加權改變結果',
}
export type Category = keyof typeof categories
export function includesContact(row: ContactRow, filter: Category, pair: Pair = pairs.history) {
  const before = row[pair[0]]
  const after = row[pair[1]]
  if (!after) return false
  const a = before.final === row.kind
  const b = after.final === row.kind
  switch (filter) {
    case 'all':
      return true
    case 'different':
      return before.final !== after.final
    case 'gained':
      return !a && b
    case 'lost':
      return a && !b
    case 'bothWrong':
      return !a && !b
    case 'bothRight':
      return a && b
    case 'overruled':
      return after.initial === row.kind && !b
    case 'weight':
      return pair[1] === 'revised' && !!row.unweighted && row.unweighted.final !== after.final
  }
}
export function score(rows: ContactRow[], version: Version) {
  const hits = rows.filter(row => row[version]?.final === row.kind).length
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
