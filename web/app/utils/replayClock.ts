import { shallowRef, type ShallowRef } from 'vue'

/**
 * The picture that is on screen. Only what is drawn per frame reads it, so sixty changes a second
 * do not render the page again. Pass the object itself, not its values, to a component.
 */
export interface ReplayClock {
  readonly frame: ShallowRef<number>
  readonly seconds: ShallowRef<number>
}

export function createReplayClock(): ReplayClock {
  return Object.freeze({ frame: shallowRef(0), seconds: shallowRef(0) })
}

export function formatClock(value: number) {
  const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
