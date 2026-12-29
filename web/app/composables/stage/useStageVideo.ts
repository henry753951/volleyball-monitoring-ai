import { computed, onBeforeUnmount, readonly, ref, watch } from 'vue'
import type { StageClipState } from '~/lib/stage/stageLink'
import { emptyVideo } from '~/utils/media/emptyVideo'
import { bufferedAhead, clipIsReady } from '~/utils/stage/stageClipReady'
import { clipStatus, holdClip, useClipSource } from '../media/useClipStore'

const CHECK_MS = 100
const RETRIES = 3
const DEVICE_ERRORS = 2
const RETRY_MS = 1_000
/** Asking the device for a clip takes a moment; then the normal address is used. */
const DEVICE_MS = 350
/** With nothing new for this long, neither data nor a better state, the clip will not come. */
const FAILED_AFTER_MS = 60_000
/** The same while it is stored first; then its address is tried instead. */
const STORE_STALLED_MS = 20_000
/** A clip that the store does not start to load is there already, or is played from its address. */
const STORE_STARTS_MS = 300

/**
 * Loads one clip for the big screen. It is `ready` only when it can play through, and `failed`
 * when it cannot be read; until then whatever is on screen has to stay there.
 */
export function useStageVideo(
  video: () => HTMLVideoElement | null,
  url: () => string | null,
  options: {
    /** The part that will be played, in seconds. */
    part: () => { from: number; to: number | null }
    /**
     * The whole clip is stored first: then the line can break, and both windows of this computer
     * share one download. Otherwise it plays from its address, which loads only the part.
     */
    stored?: boolean
    /** Another window loads this clip now; a second download would take half of the line. */
    wait?: () => boolean
  },
) {
  const wait = options.wait ?? (() => false)
  const released = ref(!options.stored && !wait())
  const source = useClipSource(() => (released.value ? url() : null))
  /** The address does not change once it is in use: that would start the clip again. */
  const src = ref<string | null>(null)
  const state = ref<Exclude<StageClipState, 'none'>>(url() ? 'loading' : 'failed')
  const loaded = ref(0)
  const copy = computed(() => clipStatus(url()))
  const progress = computed(() =>
    state.value === 'ready' ? 1 : Math.min(0.99, Math.max(loaded.value, copy.value.progress)),
  )
  let timer: ReturnType<typeof setInterval> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let attempts = 0
  let deviceErrors = 0
  let held: { url: string; leave: () => void } | null = null
  let startedAt = 0
  let movedAt = 0
  let moved = ''
  let firstData: { at: number; ahead: number } | null = null

  function hold(value: string | null) {
    if (held?.url === value) return
    held?.leave()
    held = value ? { url: value, leave: holdClip(value) } : null
  }
  /** Whether the player may have the clip now. */
  function release(waited: number, stalled: boolean) {
    const { state: known } = copy.value
    if (known !== 'ready') {
      if (wait()) {
        startedAt = Date.now()
        return
      }
      if (options.stored && !held) {
        startedAt = Date.now()
        hold(url())
        return
      }
      const coming = known !== 'failed' && (known !== 'idle' || waited <= STORE_STARTS_MS)
      if (options.stored && coming && !stalled) return
    }
    startedAt = Date.now()
    released.value = true
  }
  function settle(value: 'ready' | 'failed') {
    clearInterval(timer)
    clearTimeout(retry)
    state.value = value
  }
  function check() {
    const element = video()
    const now = Date.now()
    const { buffered, readyState: known, seeking } = element ?? {}
    const loadedTo = buffered?.length ? buffered.end(buffered.length - 1) : 0
    const sign = [released.value, wait(), copy.value.progress, known, seeking, loadedTo].join()
    if (sign !== moved) [moved, movedAt] = [sign, now]
    const still = now - movedAt
    if (!released.value) return release(now - startedAt, !wait() && still > STORE_STALLED_MS)
    if (still > FAILED_AFTER_MS) return settle('failed')
    if (!element || element.readyState < 1 || element.seeking) return
    const { from, to } = options.part()
    const at = element.currentTime
    if (Math.abs(at - from) > 0.5) return
    const length = Math.min(to ?? Infinity, element.duration || 0) - at
    const ahead = bufferedAhead(element.buffered, at)
    if (length > 0) loaded.value = Math.min(1, ahead / length)
    if (!ahead) return
    firstData ??= { at: Date.now(), ahead }
    const seconds = (Date.now() - firstData.at) / 1_000
    const rate = seconds > 0.3 ? (ahead - firstData.ahead) / seconds : 0
    const { readyState, networkState } = element
    const idle = networkState === HTMLMediaElement.NETWORK_IDLE && seconds > 0.5
    if (clipIsReady({ readyState, ahead, length, rate, idle })) settle('ready')
  }
  function start() {
    clearInterval(timer)
    state.value = 'loading'
    firstData = null
    startedAt = movedAt = Date.now()
    timer = setInterval(check, CHECK_MS)
  }
  /** The element could not read the clip. */
  function onError() {
    if (state.value !== 'loading') return
    if (source.onDevice.value && ++deviceErrors <= DEVICE_ERRORS) {
      // Often only this one read failed; after a second error the normal address follows.
      src.value = null
      firstData = null
      source.reload()
      return
    }
    if (attempts >= RETRIES) return settle('failed')
    attempts += 1
    src.value = null
    firstData = null
    clearTimeout(retry)
    retry = setTimeout(
      () => {
        source.reload()
        retry = setTimeout(() => (src.value = source.src.value ?? url()), DEVICE_MS)
      },
      RETRY_MS * 2 ** (attempts - 1),
    )
  }

  watch(
    url,
    value => {
      // A clip that is on air stays, whatever the match data says meanwhile.
      if (state.value === 'ready' || import.meta.server) return
      clearTimeout(retry)
      attempts = 0
      deviceErrors = 0
      loaded.value = 0
      src.value = null
      hold(options.stored && !wait() ? value : null)
      if (!value) return settle('failed')
      start()
    },
    { immediate: true },
  )
  watch(
    source.src,
    value => {
      if (!src.value && !attempts) src.value = value
    },
    { immediate: true },
  )
  let element: HTMLVideoElement | null = null
  watch(
    video,
    next => {
      if (element && element !== next) emptyVideo(element)
      element = next
    },
    { flush: 'post', immediate: true },
  )
  onBeforeUnmount(() => {
    clearInterval(timer)
    clearTimeout(retry)
    hold(null)
    if (element) emptyVideo(element)
  })
  return { src: readonly(src), state: readonly(state), progress, onError }
}
