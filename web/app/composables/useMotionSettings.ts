import { useLocalStorage } from '@vueuse/core'
import { hasInjectionContext, inject, type InjectionKey, type Ref } from 'vue'
import {
  coachDefaults,
  motionDefaults,
  type MotionScope,
  type MotionOptions,
} from '~/utils/motionLayers'

/** Inside the preview of the desk: the settings that are tried out, not those on air. */
export const PREVIEW_MOTION: InjectionKey<Ref<MotionOptions>> = Symbol('preview-motion')

/** The desk and stage share a browser. A coach or annotator must never change the programme. */
export function useMotionSettings(scope: MotionScope): Ref<MotionOptions> {
  const preview = scope === 'stage' && hasInjectionContext() ? inject(PREVIEW_MOTION, null) : null
  return (
    preview ??
    useLocalStorage<MotionOptions>(
      'volley-motion-v1-' + scope,
      { ...(scope === 'coach' ? coachDefaults : motionDefaults) },
      { initOnMounted: true, mergeDefaults: true },
    )
  )
}
