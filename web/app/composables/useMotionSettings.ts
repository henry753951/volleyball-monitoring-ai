import { useLocalStorage } from '@vueuse/core'
import { motionDefaults, type MotionScope, type MotionOptions } from '~/utils/motionLayers'

/** The desk and stage share a browser. A coach or annotator must never change the programme. */
export function useMotionSettings(scope: MotionScope) {
  return useLocalStorage<MotionOptions>(
    'volley-motion-v1-' + scope,
    { ...motionDefaults },
    { initOnMounted: true, mergeDefaults: true },
  )
}
