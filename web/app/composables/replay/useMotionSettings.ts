import { useLocalStorage } from '@vueuse/core'
import { hasInjectionContext, inject, type InjectionKey, type Ref } from 'vue'
import {
  coachDefaults,
  motionDefaults,
  type MotionScope,
  type MotionOptions,
} from '~/utils/replay/motionLayers'

/** Inside the preview of the desk: the settings that are tried out, not those on air. */
export const PREVIEW_MOTION: InjectionKey<Ref<MotionOptions>> = Symbol('preview-motion')

/** What settings from before get once. */
function bringUp(scope: MotionScope) {
  try {
    const key = 'volley-motion-v1-' + scope
    const change = (mark: string, values: Partial<MotionOptions>) => {
      if (localStorage.getItem(mark)) return
      localStorage.setItem(mark, '1')
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null')
      if (stored && typeof stored === 'object')
        localStorage.setItem(key, JSON.stringify({ ...stored, ...values }))
    }
    // The floor came along with the players before it had a switch of its own.
    change(key + ':floor', { maskCourt: false })
    if (scope === 'annotation') return
    change(key + ':height', { ballHeight: true, smooth: true })
    // The camera directs itself since then; an angle that was turned long ago must not stop it.
    change(key + ':directed', { autoOrbit: true, angle: 0 })
  } catch {
    // Without storage the settings are the defaults anyway.
  }
}

/** The desk and stage share a browser. A coach or annotator must never change the programme. */
export function useMotionSettings(scope: MotionScope): Ref<MotionOptions> {
  const preview = scope === 'stage' && hasInjectionContext() ? inject(PREVIEW_MOTION, null) : null
  if (import.meta.client) bringUp(scope)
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
