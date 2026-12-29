import type { StageMoment } from '../stage/stageHighlights'

/** What makes a rally worth keeping. Every weight is one of four words on the desk. */
export const WEIGHTS = [
  { value: '0', label: '不看' },
  { value: '1', label: '低' },
  { value: '2', label: '中' },
  { value: '3', label: '高' },
] as const
const FACTOR = [0, 0.5, 1, 2.5] as const
export type Weight = 0 | 1 | 2 | 3
export const reelKinds = [
  { key: 'spike', label: '殺球' },
  { key: 'block', label: '攔網' },
  { key: 'ace', label: '發球' },
] as const
export type ReelKind = (typeof reelKinds)[number]['key']
export const reelWeights = [
  { key: 'long', label: '回合長', why: '來回越多次越前面。' },
  { key: 'speed', label: '球速快', why: '殺球和發球超過 60 km/h 開始加分，越快越多。' },
  { key: 'late', label: '關鍵分', why: '20 分以後、追平、超前和拿下一局的球。' },
  { key: 'rare', label: '少見的得分', why: '發球直接得分和攔網得分。' },
] as const
export type ReelWeight = (typeof reelWeights)[number]['key']
export interface ReelRules extends Record<ReelWeight, Weight> {
  /** Rallies of one set; null keeps all of them. */
  perSet: number | null
  kinds: readonly ReelKind[]
}
export const MOST_PER_SET = 25
const ALL: readonly ReelKind[] = ['spike', 'block', 'ace']

export const reelPresets = {
  精選: { perSet: 8, kinds: ALL, long: 2, speed: 2, late: 2, rare: 2 },
  多一點: { perSet: 15, kinds: ALL, long: 2, speed: 2, late: 2, rare: 2 },
  每一分都收: { perSet: null, kinds: ALL, long: 2, speed: 2, late: 2, rare: 2 },
  重砲: { perSet: 8, kinds: ['spike', 'ace'], long: 0, speed: 3, late: 1, rare: 1 },
  關鍵時刻: { perSet: 8, kinds: ALL, long: 1, speed: 1, late: 3, rare: 1 },
  長回合: { perSet: 8, kinds: ALL, long: 3, speed: 0, late: 1, rare: 0 },
} as const satisfies Record<string, ReelRules>
export type ReelPreset = keyof typeof reelPresets
export const DEFAULT_REEL_RULES: ReelRules = reelPresets.精選

const same = (a: ReelRules, b: ReelRules) =>
  a.perSet === b.perSet &&
  reelWeights.every(({ key }) => a[key] === b[key]) &&
  reelKinds.every(({ key }) => a.kinds.includes(key) === b.kinds.includes(key))
/** The name of the rules, when nobody changed a detail of them. */
export const presetOf = (rules: ReelRules) =>
  (Object.keys(reelPresets) as ReelPreset[]).find(name => same(reelPresets[name], rules)) ?? null

export function parseReelRules(value: unknown): ReelRules {
  const rules = (value && typeof value === 'object' ? value : {}) as Partial<ReelRules>
  const weight = (key: ReelWeight): Weight =>
    ([0, 1, 2, 3] as unknown[]).includes(rules[key]) ? rules[key]! : DEFAULT_REEL_RULES[key]
  const kinds = Array.isArray(rules.kinds) ? ALL.filter(kind => rules.kinds!.includes(kind)) : ALL
  const { perSet } = rules
  return {
    perSet:
      perSet === null
        ? null
        : typeof perSet === 'number' && Number.isInteger(perSet) && perSet >= 1
          ? Math.min(MOST_PER_SET, perSet)
          : DEFAULT_REEL_RULES.perSet,
    kinds: kinds.length ? kinds : ALL,
    long: weight('long'),
    speed: weight('speed'),
    late: weight('late'),
    rare: weight('rare'),
  }
}

/** How long a reel runs, in words. */
export function reelLength(seconds: number) {
  const s = Math.round(seconds)
  return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`
}

const FAST_KMH = 60
const RARE: Partial<Record<StageMoment['kind'], number>> = { ace: 6, block: 5 }
/** How much a rally wants to be in the reel. `worth` is what the point meant for the set. */
export function reelScore(moment: StageMoment, rules: ReelRules, worth: number) {
  const fast = Math.max(0, ((moment.kmh ?? 0) - FAST_KMH) / 8)
  return (
    moment.contacts * FACTOR[rules.long] +
    fast * FACTOR[rules.speed] +
    worth * FACTOR[rules.late] +
    (RARE[moment.kind] ?? 0) * FACTOR[rules.rare]
  )
}
