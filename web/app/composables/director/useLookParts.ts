import { computed } from 'vue'
import type { LookState } from '~/composables/director/useLook'
import { showsOriginalView } from '~/utils/replay/motionLayers'
import { allowsMotionOption, type MotionSwitch } from '~/utils/replay/motionSwitches'
import { lookParts, lookShows, type LookKey } from '~/utils/director/scenarios'

/** All results that can be drawn, by kind, with what is on and what the picture can show. */
export function useLookParts(state: LookState, without: () => readonly LookKey[] | undefined) {
  const { scope } = state
  const motion = computed(() => state.look.value.motion)
  const off = computed(() => scope !== 'annotation' && !state.look.value.layers.on)
  const view = computed(() => (motion.value.view === 'split' ? 'figure' : motion.value.view))
  const original = computed(() => showsOriginalView(motion.value.view, true, false))
  function usable(key: LookKey, layer: boolean) {
    if (off.value) return false
    if (!layer) return allowsMotionOption(motion.value, scope, key as MotionSwitch)
    if (scope === 'stage') return true
    // The coach's marks are drawn on the whole picture; a cut picture only keeps the ball.
    if (key === 'map' && view.value === 'window') return false
    return original.value || (key === 'ball' && view.value === 'figure')
  }
  const groups = computed(() =>
    [...new Set(lookParts(scope).map(part => part.group))].map(name => ({
      name,
      parts: lookParts(scope)
        .filter(part => part.group === name && !without()?.includes(part.key))
        .map(part => ({
          ...part,
          on: lookShows(state.look.value, part),
          usable: usable(part.key, part.layer),
          lit: state.changed.value.some(change => change.key === part.key),
        })),
    })),
  )
  return { groups, off, view }
}
