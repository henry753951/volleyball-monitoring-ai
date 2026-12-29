/** What people marked. Everything that is no serve, reception or spike is one kind. */
export const kinds = ['serve', 'receive', 'spike', 'other'] as const
export type Kind = (typeof kinds)[number]
export const kindNames: Record<Kind, string> = {
  serve: '發球',
  receive: '接發球',
  spike: '扣球',
  other: '其他',
}

export const versions = ['original', 'marked', 'automatic'] as const
export type Version = (typeof versions)[number]
export const titles: Record<Version, string> = {
  original: '原系統',
  marked: '照標記時間',
  automatic: '全自動',
}
export type Pair = readonly [Version, Version]

/** One touch as one version saw it. */
export interface Result {
  rally: string | null
  run: string | null
  track: number | null
  /** Where the system saw the touch, in the frames of its own clip. */
  frame: number | null
  label: string | null
  kmh: number | null
  /** Its clip runs this much ahead of the clip of the original. */
  shiftUs: number
  /** `waiting`: not analysed yet. `missed`: no touch was found there. */
  state?: 'waiting' | 'missed'
}
export interface ContactRow {
  set: number
  ordinal: number
  /** Place of the touch in its rally, from 0. */
  seq: number
  /** From the start of the clip of the original. */
  timeUs: number
  team: string | null
  jersey: string | null
  kind: Kind
  results: Partial<Record<Version, Result>>
}
export interface ComparedVersion {
  key: Version
  match: string
  /** Rallies that are still to be analysed. */
  waiting: number
  /** Touches it found where nobody marked one. */
  extra: number
}
export interface Comparison {
  title: string
  updatedAt: string
  versions: ComparedVersion[]
  rows: ContactRow[]
}

const LABELS: Readonly<Record<string, string>> = {
  serving: '發球',
  digging: '接球',
  spiking: '扣球',
  setting: '舉球',
  blocking: '攔網',
}
const RIGHT: Readonly<Record<Kind, readonly string[]>> = {
  serve: ['serving'],
  receive: ['digging'],
  spike: ['spiking'],
  other: ['setting', 'digging', 'blocking'],
}

export function resultText(result: Result | undefined) {
  if (!result || result.state === 'waiting') return '分析中'
  if (result.state === 'missed') return '沒抓到'
  return LABELS[result.label ?? ''] ?? '沒判出'
}
/** `null` while there is nothing to judge yet. */
export function isRight(row: ContactRow, version: Version): boolean | null {
  const result = row.results[version]
  if (!result || result.state === 'waiting') return null
  return !result.state && RIGHT[row.kind].includes(result.label ?? '')
}
export function score(rows: readonly ContactRow[], version: Version) {
  const judged = rows.map(row => isRight(row, version)).filter(right => right !== null)
  const hits = judged.filter(Boolean).length
  return {
    hits,
    total: judged.length,
    rate: judged.length ? ((100 * hits) / judged.length).toFixed(1) + '%' : '—',
  }
}

export const categories = {
  all: '全部',
  different: '兩版不同',
  gained: '變對',
  lost: '變錯',
  bothWrong: '都錯',
} as const
export type Category = keyof typeof categories
export function includesContact(row: ContactRow, category: Category, pair: Pair) {
  if (category === 'all') return true
  const [before, after] = pair.map(version => isRight(row, version))
  if (before === null || after === null) return false
  switch (category) {
    case 'different':
      return resultText(row.results[pair[0]]) !== resultText(row.results[pair[1]])
    case 'gained':
      return !before && after
    case 'lost':
      return before && !after
    case 'bothWrong':
      return !before && !after
  }
}

export function pairsOf(present: readonly Version[]): Pair[] {
  return present.flatMap((before, index) =>
    present.slice(index + 1).map(after => [before, after] as const),
  )
}
/** A link may name the rally of any version. */
export function locateContact(rows: readonly ContactRow[], rally: unknown, seq: unknown) {
  if (typeof rally !== 'string') return
  return rows.find(
    row =>
      String(row.seq) === seq &&
      Object.values(row.results).some(result => result.rally === rally && !result.state),
  )
}
export function contactQuery(row: ContactRow) {
  return { rally: row.results.original?.rally ?? '', seq: String(row.seq) }
}
