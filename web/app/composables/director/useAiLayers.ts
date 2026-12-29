import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'
import { DEFAULT_LAYERS, parseStageLayers, type StageLayers } from '~/lib/stage/stageLink'

export const AI_LAYERS_KEY = 'vollyai-stage-layers'

/**
 * The AI layers of the big screen: `on` is the main switch, the others keep their own setting
 * while it is off. Remembered on this computer for all matches. `useStageLink` sends every change
 * to the big screen, so a page only has to apply them here.
 */
export function useAiLayers() {
  const stored = useLocalStorage<StageLayers>(
    AI_LAYERS_KEY,
    { ...DEFAULT_LAYERS },
    { initOnMounted: true, mergeDefaults: true },
  )
  const layers = computed(() => parseStageLayers(stored.value))
  return {
    layers,
    apply(value: StageLayers) {
      stored.value = parseStageLayers(value)
    },
  }
}
