/** How much the 3D hall may cost on this device.
 *
 * It starts from what the device says about itself and then goes by what the screen really does.
 * Players, ball and lines are in every step. */

export interface Quality {
  /** Share of the full resolution. */
  sharp: number
  /** The floor mirrors who stands on it. */
  mirror: boolean
  /** Side of the shadow map; 0 leaves only the dark under the shoes. */
  shadow: number
  /** Share of the seats that are taken. */
  crowd: number
}

/** The seats go first, for nobody counts them. How sharp the players are goes last. */
export const STEPS: readonly Quality[] = [
  { sharp: 1, mirror: true, shadow: 2048, crowd: 1 },
  { sharp: 1, mirror: true, shadow: 2048, crowd: 0.5 },
  { sharp: 1, mirror: true, shadow: 1024, crowd: 0.2 },
  { sharp: 1, mirror: false, shadow: 1024, crowd: 0.2 },
  { sharp: 1, mirror: false, shadow: 0, crowd: 0.1 },
  { sharp: 0.85, mirror: false, shadow: 0, crowd: 0.1 },
  { sharp: 0.7, mirror: false, shadow: 0, crowd: 0 },
]

/** A screen of 60 pictures a second has 16.7 ms for each. */
const SLOW_MS = 24
const SMOOTH_MS = 18.5
/** Longer than this nobody was drawing, or the page was hidden. */
const PAUSE_MS = 250
const LOOK = 40
/** Looks in a row that have to be smooth before a better step is tried. */
const PATIENCE = 6

export interface Device {
  phone: boolean
  cores: number
  memory: number
}

function thisDevice(): Device {
  const { hardwareConcurrency = 8, deviceMemory = 8 } = navigator as Navigator & {
    deviceMemory?: number
  }
  return {
    phone:
      Math.min(screen.width, screen.height) < 900 &&
      !!globalThis.matchMedia?.('(pointer: coarse)').matches,
    cores: hardwareConcurrency,
    memory: deviceMemory,
  }
}

export function firstStep({ phone, cores, memory }: Device) {
  if (phone) return cores <= 4 || memory <= 3 ? 4 : 3
  return cores <= 4 || memory <= 4 ? 2 : 0
}

export function createPace(step: number) {
  let sum = 0
  let count = 0
  let smooth = 0
  let patience = PATIENCE
  let tried = false
  return {
    get step() {
      return step
    },
    /** Takes the time between two pictures of the screen while the hall is drawn. */
    add(ms: number) {
      if (ms > PAUSE_MS) return
      sum += ms
      if (++count < LOOK) return
      const mean = sum / count
      sum = count = 0
      if (mean > SLOW_MS && step < STEPS.length - 1) {
        // A step that was too much is not tried again so soon.
        if (tried) patience *= 2
        tried = false
        smooth = 0
        step++
      } else if (mean < SMOOTH_MS) {
        if (++smooth < patience || step === 0) return
        smooth = 0
        tried = true
        step--
      } else smooth = 0
    },
  }
}

let pace: ReturnType<typeof createPace> | undefined
let watching = false

/** What to draw with now. Every call also looks how long the screen takes for the next picture. */
export function quality(): Quality {
  pace ??= createPace(firstStep(thisDevice()))
  if (!watching && typeof requestAnimationFrame === 'function') {
    watching = true
    requestAnimationFrame(first =>
      requestAnimationFrame(second => {
        watching = false
        pace!.add(second - first)
      }),
    )
  }
  return STEPS[pace.step]!
}
