import { useLocalStorage, useTimeoutFn } from '@vueuse/core'
import { computed, shallowRef } from 'vue'
import type { MotionScope } from '~/utils/replay/motionLayers'
import {
  isScenario,
  lookChanges,
  nearestScenario,
  OWN,
  readLook,
  sameLook,
  savedLook,
  scenarioLook,
  scenarioNames,
  soloLook,
  type Look,
  type LookChange,
  type LookKey,
  type LookName,
  type ScenarioName,
} from '~/utils/director/scenarios'

const SHOWN_MS = 2_400
const STEPS_BACK = 20

interface State {
  look: Look
  /** The scenario it started from; empty in settings from before the scenarios. */
  base: string
}
const isName = (name: string): name is ScenarioName => scenarioNames.includes(name as ScenarioName)

/**
 * How rallies look on one page: the scenarios, every detail of them, and the way back. With `draft`
 * a change waits until `apply`, so the audience never sees somebody trying things out.
 */
export function useLook(options: {
  scope: MotionScope
  read: () => { layers?: unknown; motion?: unknown }
  write: (look: Look) => void
  draft?: boolean
}) {
  const { scope } = options
  const base = useLocalStorage(`volley-look-base-${scope}`, '', { initOnMounted: true })
  // The coach's key is older than this file, so a scenario saved there is still found.
  const saved = useLocalStorage(`volley-${scope}-profile-v1`, '', { initOnMounted: true })
  const own = computed(() => savedLook(saved.value, scope))
  const live = computed<State>(() => ({ look: readLook(options.read(), scope), base: base.value }))
  const draft = shallowRef<State | null>(null)
  const state = computed(() => draft.value ?? live.value)
  const look = computed(() => state.value.look)
  const pending = computed(
    () => draft.value !== null && !sameLook(draft.value.look, live.value.look),
  )

  const past = shallowRef<State[]>([])
  /** What the last press changed, for a moment. */
  const changed = shallowRef<LookChange[]>([])
  const { start } = useTimeoutFn(() => (changed.value = []), SHOWN_MS, { immediate: false })
  function store(value: State) {
    options.write(value.look)
    base.value = value.base
  }
  function show(next: State) {
    changed.value = lookChanges(look.value, next.look, scope)
    start()
    if (options.draft) draft.value = next
    else store(next)
  }
  let sliding = ''
  function put(next: State, slider = '') {
    if (next.base === state.value.base && sameLook(next.look, look.value)) return
    // One pull on a slider is one step back.
    if (!slider || slider !== sliding) past.value = [...past.value, state.value].slice(-STEPS_BACK)
    sliding = slider
    show(next)
  }

  const lookOf = (name: LookName) =>
    name === OWN ? own.value : scenarioLook(name, scope, look.value)
  const isExactly = (name: LookName) =>
    name === OWN
      ? !!own.value && lookChanges(look.value, own.value, scope).length === 0
      : isScenario(look.value, name, scope)
  /** The chosen scenario, and whether somebody changed a detail of it. */
  const active = computed<{ name: LookName; adapted: boolean }>(() => {
    const from = state.value.base
    const name = isName(from) || (from === OWN && own.value) ? (from as LookName) : null
    const exact = [...(name ? [name] : []), OWN, ...scenarioNames] as LookName[]
    const match = exact.find(isExactly)
    return match
      ? { name: match, adapted: false }
      : { name: name ?? nearestScenario(look.value, scope), adapted: true }
  })

  /** The switch under the finger: the preview shows its result alone, so that it can be found. */
  const solo = shallowRef<LookKey | null>(null)
  const seen = computed(() => (solo.value ? soloLook(look.value, solo.value, scope) : look.value))

  return {
    scope,
    look,
    solo,
    seen,
    own,
    active,
    pending,
    changed,
    canUndo: computed(() => past.value.length > 0),
    lookOf,
    pick(name: LookName) {
      const next = lookOf(name)
      if (next) put({ look: next, base: name })
    },
    edit(next: Look, slider?: string) {
      put({ look: next, base: active.value.name }, slider)
    },
    undo() {
      const before = past.value.at(-1)
      if (!before) return
      past.value = past.value.slice(0, -1)
      sliding = ''
      show(before)
    },
    saveOwn() {
      saved.value = JSON.stringify(look.value)
      put({ look: look.value, base: OWN })
    },
    /** Puts the draft on air. */
    apply() {
      if (draft.value) store(draft.value)
      draft.value = null
    },
    /** Another device took over; what was tried out here is gone. */
    discard() {
      draft.value = null
      past.value = []
    },
  }
}
export type LookState = ReturnType<typeof useLook>
