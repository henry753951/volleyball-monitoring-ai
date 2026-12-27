import { computed, shallowRef, watch } from 'vue'
import { playCloseUp, type StageCloseUp } from '~/utils/stageCloseUp'

/** A reel clip and a standalone rally each own their camera and its readiness. */
export function useStageCloseUp(onChange: (visible: boolean) => void) {
  const highlight = shallowRef<StageCloseUp | null>(null)
  const frozen = computed(() => highlight.value?.impact !== undefined && highlight.value.impact < 1)
  let ready = false
  let stop: (() => void) | undefined
  watch(() => !!highlight.value, onChange)
  function clear() {
    stop?.()
    stop = undefined
    ready = false
    highlight.value = null
  }
  function start(
    element: HTMLVideoElement,
    hit: Parameters<typeof playCloseUp>[1],
    first: StageCloseUp | null,
    options: Pick<Parameters<typeof playCloseUp>[2], 'inPlace' | 'paused' | 'done'>,
  ) {
    clear()
    highlight.value = first
    stop = playCloseUp(element, hit, {
      ...options,
      canOrbit: () => ready,
      show: frame => {
        highlight.value = frame
      },
    })
  }
  return {
    highlight,
    frozen,
    start,
    clear,
    orbitReady(value: boolean) {
      ready = !!highlight.value && value
    },
  }
}
