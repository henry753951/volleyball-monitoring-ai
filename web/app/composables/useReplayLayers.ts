import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'
import {
  DEFAULT_LAYERS,
  parseStageLayers,
  type StageLayers,
  type StageSwitch,
} from '~/lib/stageLink'

export const REPLAY_LAYERS_KEY = 'vollyai-replay-layers'

/** The layers of the big screen, and three that only help a coach. */
export interface ReplayLayers extends StageLayers {
  /** What a player does, at the moment of the touch. */
  actions: boolean
  /** A small court in the corner of the picture. */
  map: boolean
  allNames: boolean
}
export const DEFAULT_REPLAY_LAYERS: ReplayLayers = {
  ...DEFAULT_LAYERS,
  actions: true,
  map: false,
  allNames: false,
  lines: false,
}

export function parseReplayLayers(value: unknown): ReplayLayers {
  const stored = value && typeof value === 'object' ? (value as Partial<ReplayLayers>) : {}
  const own = (key: 'actions' | 'map' | 'lines' | 'allNames') =>
    typeof stored[key] === 'boolean' ? stored[key] : DEFAULT_REPLAY_LAYERS[key]
  return {
    ...parseStageLayers(value),
    actions: own('actions'),
    map: own('map'),
    lines: own('lines'),
    allNames: own('allNames'),
  }
}

/**
 * The AI layers of the coach's replay, with the same names as `useAiLayers`. They are kept apart on
 * purpose: `useAiLayers` drives the big screen, and a coach page must never change what is on air.
 */
export function useReplayLayers() {
  const stored = useLocalStorage<ReplayLayers>(
    REPLAY_LAYERS_KEY,
    { ...DEFAULT_REPLAY_LAYERS },
    { initOnMounted: true, mergeDefaults: true },
  )
  const layers = computed(() => parseReplayLayers(stored.value))
  const set = (key: StageSwitch | 'actions' | 'map' | 'allNames', value: boolean) => {
    stored.value = { ...layers.value, [key]: value }
  }
  return {
    layers,
    set,
    apply(value: ReplayLayers) {
      stored.value = parseReplayLayers(value)
    },
  }
}
