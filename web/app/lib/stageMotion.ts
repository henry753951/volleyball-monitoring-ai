import { cubicBezier } from 'motion-v'

/** One timing for everything that moves the stage, so picture, plates and camera agree. */
export const MOVE_S = 0.9
export const MOVE_EASE = cubicBezier(0.7, 0, 0.16, 1)
export const MOVE_CSS = `${MOVE_S}s cubic-bezier(0.7, 0, 0.16, 1)`

export const STAGE_WIDTH = 1920
export const STAGE_HEIGHT = 1080

export function prefersStill() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
