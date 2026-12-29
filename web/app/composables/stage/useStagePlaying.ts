import { computed, inject, type InjectionKey, type Ref } from 'vue'

/** Freeze recorded media under the score doors. Loading and seeking remain independent. */
export const STAGE_COVERED: InjectionKey<Readonly<Ref<boolean>>> = Symbol('stage-covered')

export function useStagePlaying(eligible: () => boolean) {
  const covered = inject(STAGE_COVERED, null)
  return computed(() => eligible() && !covered?.value)
}
