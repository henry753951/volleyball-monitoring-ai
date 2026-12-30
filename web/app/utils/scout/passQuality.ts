import type { ScoutRow } from './scouting'

/** How well the serve was received, told by where the setter had to play the ball. */
export type PassKind = 'good' | 'fair' | 'poor'
export const PASS_KINDS = ['good', 'fair', 'poor'] as const satisfies readonly PassKind[]
export const PASS_WORDS: Record<PassKind, string> = {
  good: '接發到位',
  fair: '半到位',
  poor: '不到位',
}

const COURT_M = 18
/** The setter stands at the net: every attacker can be set from there. */
const AT_THE_NET_M = 1.5
/** Behind the attack line hardly more than the two wings are left. */
const ATTACK_LINE_M = 3
const WRITTEN: Record<string, PassKind> = { 到位: 'good', 半到位: 'fair', 不到位: 'poor' }

/**
 * What somebody wrote down counts. Otherwise the way from the net to the ball at the set, which a
 * camera beside the court sees best of all.
 */
export function passKind(row: Pick<ScoutRow, 'quality' | 'setPoint'>): PassKind | null {
  if (row.quality) return WRITTEN[row.quality] ?? null
  if (!row.setPoint) return null
  const away = Math.abs(row.setPoint.x - 0.5) * COURT_M
  return away <= AT_THE_NET_M ? 'good' : away <= ATTACK_LINE_M ? 'fair' : 'poor'
}
