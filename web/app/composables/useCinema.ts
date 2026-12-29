import { useMediaQuery } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const STAYS_MS = 3_000

/**
 * The film alone on a phone: when it is held sideways, or when somebody asked for the whole screen
 * where the browser only gives that to its own player. The controls lie on the film; they leave
 * while it plays and come back with a tap.
 */
export function useCinema(playing: () => boolean, toggle: () => void) {
  const sideways = useMediaQuery(
    '(orientation: landscape) and (max-height: 480px) and (hover: none)',
    { ssrWidth: 1280 },
  )
  const spread = ref(false)
  const cinema = computed(() => sideways.value || spread.value)
  const called = ref(false)
  const quiet = computed(() => cinema.value && playing() && !called.value)
  let timer: ReturnType<typeof setTimeout> | undefined
  function call() {
    called.value = true
    clearTimeout(timer)
    timer = setTimeout(() => (called.value = false), STAYS_MS)
  }
  /** On the film: the first tap brings the controls, the next one stops it. */
  function tap() {
    if (quiet.value) call()
    else toggle()
  }
  watch(playing, value => value && cinema.value && call())
  onBeforeUnmount(() => clearTimeout(timer))
  return { cinema, spread, quiet, tap, call }
}
