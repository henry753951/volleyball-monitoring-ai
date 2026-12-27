import { useLocalStorage } from '@vueuse/core'
import {
  coachDefaults,
  motionDefaults,
  type MotionScope,
  type MotionOptions,
} from '~/utils/motionLayers'

/** The desk and stage share a browser. A coach or annotator must never change the programme. */
export function useMotionSettings(scope: MotionScope) {
  return useLocalStorage<MotionOptions>(
    'volley-motion-v1-' + scope,
    { ...(scope === 'coach' ? coachDefaults : motionDefaults) },
    { initOnMounted: true, mergeDefaults: true },
  )
}
