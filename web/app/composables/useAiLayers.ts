import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'
import {
  DEFAULT_LAYERS,
  parseStageLayers,
  type StageLayers,
  type StageSwitch,
} from '~/lib/stageLink'

export const AI_LAYERS_KEY = 'vollyai-stage-layers'

/**
 * The AI layers of the big screen: `on` is the main switch, the others keep their own setting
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
  const layer = (key: StageSwitch) =>
    computed<boolean>({
      get: () => layers.value[key],
      set: value => (stored.value = { ...layers.value, [key]: value }),
    })
  const choice = <Key extends 'courtSize' | 'courtPlace' | 'speedPlace' | 'reelHits'>(key: Key) =>
    computed<string>({
      get: () => layers.value[key],
      set: value => (stored.value = parseStageLayers({ ...layers.value, [key]: value })),
    })
  return {
    layers,
    toggle: (key: StageSwitch) => (stored.value = { ...layers.value, [key]: !layers.value[key] }),
    on: layer('on'),
    ball: layer('ball'),
    boxes: layer('boxes'),
    names: layer('names'),
    court: layer('court'),
    speed: layer('speed'),
    lines: layer('lines'),
    reelHits: choice('reelHits'),
    courtSize: choice('courtSize'),
    courtPlace: choice('courtPlace'),
    speedPlace: choice('speedPlace'),
  }
}
