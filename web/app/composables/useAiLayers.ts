import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'
import { DEFAULT_LAYERS, parseStageLayers, type StageLayers } from '~/lib/stageLink'

export const AI_LAYERS_KEY = 'vollyai-stage-layers'

/**
 * The AI layers of the big screen: `on` is the main switch, the other three keep their own setting
 * while it is off. Remembered on this computer for all matches. `useStageLink` sends every change
 * to the big screen, so a switch only has to write one of these refs.
 */
export function useAiLayers() {
  const stored = useLocalStorage<StageLayers>(
    AI_LAYERS_KEY,
    { ...DEFAULT_LAYERS },
    { initOnMounted: true, mergeDefaults: true },
  )
  const layers = computed(() => parseStageLayers(stored.value))
  const layer = (key: keyof StageLayers) =>
    computed<boolean>({
      get: () => layers.value[key],
      set: value => (stored.value = { ...layers.value, [key]: value }),
    })
  return {
    layers,
    on: layer('on'),
    ball: layer('ball'),
    boxes: layer('boxes'),
    names: layer('names'),
  }
}
