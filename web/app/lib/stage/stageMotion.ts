import { cubicBezier } from 'motion-v'

/**
 * Every timing of the big screen. New content is visible after about 0.2 s and everything can be
 * read after 0.7 s. Nothing on the stage writes its own duration or curve.
 */
type Curve = readonly [number, number, number, number]

/** The line that draws one picture over another. */
export const WIPE = { s: 0.7, ease: [0.4, 0, 0.2, 1] as Curve }
/** Between a picture and a board, and the camera above the court. */
export const FOCUS = { s: 0.5, ease: [0.3, 0, 0.2, 1] as Curve }
/** The team plates. */
export const PLATE = { s: 0.45, out: 0.12, ease: [0.2, 0, 0, 1] as Curve }
/** The content of a board: rows follow each other by `step`. */
export const BOARD = { out: 0.12, inDelay: 0.1, in: 0.35, step: 0.03, count: 0.5, draw: 0.7 }
/** Small things over a picture: an AI layer, the hit line, a caption. */
export const LAYER_S = 0.12
/** A turned-around move still takes this long, so it never looks like a cut. */
export const SHORTEST_S = 0.25

const css = (curve: Curve) => `cubic-bezier(${curve.join(', ')})`
export const curve = (ease: Curve) => cubicBezier(...ease)

/** Set once on the stage; the styles of every scene use these names. */
export const STAGE_TIMES = {
  '--focus': `${FOCUS.s}s ${css(FOCUS.ease)}`,
  '--plate': `${PLATE.s}s ${css(PLATE.ease)}`,
  '--plate-out': `${PLATE.out}s linear`,
  '--board-out': `${BOARD.out}s linear`,
  '--board-in': `${BOARD.in}s ${css(PLATE.ease)}`,
  '--board-delay': `${BOARD.inDelay}s`,
  '--board-step': `${BOARD.step}s`,
  '--board-draw': `${BOARD.draw}s ${css(WIPE.ease)}`,
  '--layer': `${LAYER_S}s linear`,
}

/** How long a move takes that has only `distance` (0 to 1) left to go. */
export function secondsFor(full: number, distance: number) {
  return Math.min(full, Math.max(SHORTEST_S, full * Math.min(1, Math.abs(distance))))
}

export const STAGE_WIDTH = 1920
export const STAGE_HEIGHT = 1080

export function prefersStill() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
