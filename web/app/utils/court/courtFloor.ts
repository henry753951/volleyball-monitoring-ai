/**
 * A place on the court as the analysis sends it: x from the left end line to the right one, y from
 * the upper sideline to the lower one. Outside the court it is below 0 or above 1.
 */
export interface CanonicalCourtPoint {
  x: number
  y: number
}

export type CourtOrientation = 'horizontal' | 'upright'

/** Drawing units of the court: 18 m by 9 m, one unit to a centimetre. */
export const COURT_LENGTH = 1800
export const COURT_WIDTH = 900
/** Room around the lines for balls that land or are played outside. */
export const COURT_MARGIN = { ends: 180, sides: 140 } as const

/**
 * Canonical court position to drawing units, never clamped.
 *
 * Upright turns the court a quarter to the left: the left team plays at the bottom, the right team
 * at the top, and nothing is mirrored.
 */
export function courtFloorPoint(point: CanonicalCourtPoint, orientation: CourtOrientation) {
  return orientation === 'upright'
    ? { x: point.y * COURT_WIDTH, y: (1 - point.x) * COURT_LENGTH }
    : { x: point.x * COURT_LENGTH, y: point.y * COURT_WIDTH }
}

export function courtFloorViewBox(orientation: CourtOrientation) {
  const { ends, sides } = COURT_MARGIN
  return orientation === 'upright'
    ? { x: -sides, y: -ends, width: COURT_WIDTH + 2 * sides, height: COURT_LENGTH + 2 * ends }
    : { x: -ends, y: -sides, width: COURT_LENGTH + 2 * ends, height: COURT_WIDTH + 2 * sides }
}
