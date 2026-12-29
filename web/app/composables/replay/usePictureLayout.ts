import {
  inject,
  onScopeDispose,
  provide,
  shallowReactive,
  watchEffect,
  type InjectionKey,
} from 'vue'
import type { Rect } from '~/utils/stage/quietPlace'
type Zones = Map<string, Rect[]>
const KEY: InjectionKey<Zones> = Symbol('picture layout')
export function providePictureLayout() {
  provide(KEY, shallowReactive(new Map<string, Rect[]>()))
}
export function usePictureZones() {
  const zones = inject(KEY, null)
  return () => (zones ? [...zones.values()].flat() : [])
}
/** Reserve CSS pixel areas for the sibling canvas. Each player owns its own map. */
export function usePictureZone(key: string, read: () => Rect[]) {
  const zones = inject(KEY, null)
  if (!zones) return
  watchEffect(() => {
    zones.set(key, read())
  })
  onScopeDispose(() => zones.delete(key))
}
