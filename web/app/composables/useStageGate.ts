import { inject, onBeforeUnmount, provide, type InjectionKey } from 'vue'

/**
 * One rule for the whole big screen: by itself nothing goes on before everything that moves has
 * come to its end. Whoever moves says so; whoever wants to go on asks here instead of counting
 * seconds. A director who presses a button is never kept waiting.
 */
export interface StageGate {
  /** `moves` is asked again and again; it goes with the component that registered it. */
  busy: (moves: () => boolean) => void
  drop: (moves: () => boolean) => void
  /**
   * Resolves when nothing moves any more, with a moment to look at the result. `false`: it is no
   * longer wanted. While `stopped` is true, time does not count.
   */
  settled: (wanted?: () => boolean, stopped?: () => boolean) => Promise<boolean>
}
const GATE: InjectionKey<StageGate> = Symbol('stage-gate')
const STEP_MS = 50
/** The new score needs a moment to set off. */
const START_MS = 250
const LOOK_MS = 700
/** Something that never ends must not stop the show. */
const LONGEST_MS = 12_000
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export function createStageGate() {
  const moving = new Set<() => boolean>()
  const settled: StageGate['settled'] = async (wanted = () => true, stopped = () => false) => {
    await wait(START_MS)
    let spent = 0
    let still = 0
    while (still < LOOK_MS && spent < LONGEST_MS) {
      if (!wanted()) return false
      await wait(STEP_MS)
      if (stopped()) continue
      spent += STEP_MS
      still = [...moving].some(moves => moves()) ? 0 : still + STEP_MS
    }
    return wanted()
  }
  return { moving, settled }
}
export function provideStageGate(): StageGate {
  const { moving, settled } = createStageGate()
  const gate: StageGate = {
    busy: moves => moving.add(moves),
    drop: moves => moving.delete(moves),
    settled,
  }
  provide(GATE, gate)
  return gate
}
export function useStageGate(): Pick<StageGate, 'busy' | 'settled'> {
  const gate = inject(GATE, null)
  const own: (() => boolean)[] = []
  onBeforeUnmount(() => own.forEach(moves => gate?.drop(moves)))
  return {
    busy(moves) {
      own.push(moves)
      gate?.busy(moves)
    },
    settled: gate?.settled ?? (() => Promise.resolve(true)),
  }
}
