/**
 * How far every new rally is, for the list on the desk: which step it is in and about how many
 * seconds are left. Pure rules without database access.
 */
export type WorkStep = 'clip' | 'queue' | 'analysis' | 'winner'
export interface RallyWork {
  step: WorkStep
  /** Null when nobody can tell. */
  left_s: number | null
  /** How long all of it takes, to draw how much is done. */
  total_s: number | null
}
export interface WorkRally {
  id: string
  /** Its analysis is there. */
  analysedAt: Date | null
  failed: boolean
  clipReady: boolean
  clipSeconds: number
  /** When its analysis was asked for. */
  queuedAt: Date | null
  /** Null while the analysis waits for its turn. */
  startedAt: Date | null
  /** Who got the point is known, was given by hand, or nobody asks for it. */
  settled: boolean
  /** A piece without a point: the rally before does not wait for it. */
  notPlayed: boolean
}

const CLIP_S = 12
/** Measured on a live match: 50 to 105 seconds for clips of 5 to 25 seconds, two at a time. */
const ANALYSIS_S = 50
const ANALYSIS_PER_CLIP_S = 2.2
const AT_ONCE = 2
/** An estimate never says that it is over; the result does. */
const LEAST_S = 3
/** The point is worked out this soon after the analysis of the next rally. */
const SETTLES_S = 12

/** The newest rally goes first, but one that waited this long goes before all newer ones. */
export const WAITS_AT_MOST_S = 120

const analysisTime = (rally: WorkRally) => ANALYSIS_S + ANALYSIS_PER_CLIP_S * rally.clipSeconds

/** In playing order. */
export function rallyWork(rallies: readonly WorkRally[], live: boolean, now: Date) {
  const work = new Map<string, RallyWork>()
  const readyIn = new Map<string, number>()
  const open = rallies.filter(rally => !rally.analysedAt && !rally.failed)
  const since = (at: Date) => (now.getTime() - at.getTime()) / 1_000
  let ahead = 0
  const add = (rally: WorkRally, step: WorkStep, left: number, total: number) => {
    const left_s = Math.max(LEAST_S, Math.round(left))
    readyIn.set(rally.id, left_s)
    work.set(rally.id, { step, left_s, total_s: Math.round(Math.max(total, left_s)) })
  }
  for (const rally of open.filter(item => item.startedAt)) {
    const total = analysisTime(rally)
    const left = Math.max(LEAST_S, total - since(rally.startedAt!))
    ahead += left
    add(rally, 'analysis', left, total + CLIP_S)
  }
  const waiting = open.filter(item => !item.startedAt)
  const late = (rally: WorkRally) =>
    rally.queuedAt !== null && since(rally.queuedAt) > WAITS_AT_MOST_S
  for (const rally of [
    ...waiting.filter(late),
    ...waiting.filter(item => !late(item)).toReversed(),
  ]) {
    const wait = ahead / AT_ONCE
    const cut = rally.clipReady ? 0 : CLIP_S
    add(
      rally,
      rally.clipReady ? 'queue' : 'clip',
      cut + wait + analysisTime(rally),
      cut + wait + analysisTime(rally) + CLIP_S,
    )
    ahead += analysisTime(rally)
  }
  rallies.forEach((rally, index) => {
    if (!rally.analysedAt || rally.settled || rally.notPlayed) return
    const next = rallies.slice(index + 1).find(item => !item.notPlayed && !item.failed)
    if (!next) {
      if (live) work.set(rally.id, { step: 'winner', left_s: null, total_s: null })
      return
    }
    const left = next.analysedAt
      ? SETTLES_S - since(next.analysedAt)
      : (readyIn.get(next.id) ?? 0) + SETTLES_S
    if (left > 0) work.set(rally.id, { step: 'winner', left_s: Math.round(left), total_s: null })
  })
  return work
}
