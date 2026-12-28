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

/** The scenarios show the height of the ball since then; settings from before get it once. */
function bringUp(scope: MotionScope) {
  try {
    const key = 'volley-motion-v1-' + scope
    const mark = key + ':height'
    if (localStorage.getItem(mark)) return
    localStorage.setItem(mark, '1')
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (stored && typeof stored === 'object')
      localStorage.setItem(key, JSON.stringify({ ...stored, ballHeight: true, smooth: true }))
  } catch {
    // Without storage the settings are the defaults anyway.
  }
}

/** The desk and stage share a browser. A coach or annotator must never change the programme. */
export function useMotionSettings(scope: MotionScope): Ref<MotionOptions> {
  const preview = scope === 'stage' && hasInjectionContext() ? inject(PREVIEW_MOTION, null) : null
  if (import.meta.client && scope !== 'annotation') bringUp(scope)
  return (
    preview ??
    useLocalStorage<MotionOptions>(
      'volley-motion-v1-' + scope,
      {
        ...(scope === 'coach' ? coachDefaults : motionDefaults),
        ballHeight: scope !== 'annotation',
      },
      { initOnMounted: true, mergeDefaults: true },
    )
  )
}
