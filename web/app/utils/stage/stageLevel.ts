/**
 * How much the big screen leaves out on a busy computer, one step at a time. Names, score and the
 * point plate are never dropped.
 */
export const STAGE_LEVEL = {
  halfRate: 1,
  smallCanvas: 2,
  calm: 3,
  noBoxes: 4,
  noTrail: 5,
} as const
export const HIGHEST_LEVEL = STAGE_LEVEL.noTrail

const TOO_MANY_LATE = 0.08
const FEW_LATE = 0.02
const BUSY_WINDOWS = 2
const CALM_WINDOWS = 6
const BETWEEN_STEPS_UP_MS = 60_000

export interface StageLoad {
  level: number
  busy: number
  calm: number
  /** When it last took something back. */
  raisedAt: number
}
export const NO_LOAD: StageLoad = { level: 0, busy: 0, calm: 0, raisedAt: 0 }

/** Called after every window of 5 seconds with the share of frames that came too late. */
export function nextLoad(load: StageLoad, lateShare: number, now: number): StageLoad {
  const busy = lateShare > TOO_MANY_LATE ? load.busy + 1 : 0
  const calm = lateShare < FEW_LATE ? load.calm + 1 : 0
  if (busy >= BUSY_WINDOWS)
    return { ...load, level: Math.min(HIGHEST_LEVEL, load.level + 1), busy: 0, calm: 0 }
  if (calm >= CALM_WINDOWS && load.level > 0 && now - load.raisedAt >= BETWEEN_STEPS_UP_MS)
    return { level: load.level - 1, busy: 0, calm: 0, raisedAt: now }
  return { ...load, busy, calm }
}
