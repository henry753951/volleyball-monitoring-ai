import { onBeforeUnmount, onMounted } from 'vue'

const CHECK_MS = 1_000
/** A player that has its data and still stands usually goes on when it is asked again. */
const NUDGE_MS = 1_500
const RESTART_MS = 3_500

/**
 * Calls back once when a video that should be playing has not moved for a while, so a clip that
 * stops loading cannot hold the big screen.
 */
export function useStalledVideo(
  video: () => HTMLVideoElement | null,
  options: { playing: () => boolean; patienceMs: number; onStalled: () => void },
) {
  let position = -1
  let movedAt = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let restarted = false
  function check() {
    const now = Date.now()
    const at = video()?.currentTime ?? 0
    // Browsers pause the pictures of a covered window; that is not a stall.
    if (!options.playing() || document.hidden || at !== position) {
      position = at
      movedAt = now
      return
    }
    const element = video()
    if (element && element.readyState >= 3 && now - movedAt >= NUDGE_MS) {
      if (now - movedAt >= RESTART_MS && at < 0.5 && !restarted) {
        // It never began: only loading it again helps.
        restarted = true
        element.load()
      }
      if (element.paused || restarted) void element.play().catch(() => undefined)
      else element.currentTime = at
    }
    if (now - movedAt < options.patienceMs) return
    clearInterval(timer)
    options.onStalled()
  }
  onMounted(() => {
    movedAt = Date.now()
    timer = setInterval(check, CHECK_MS)
  })
  onBeforeUnmount(() => clearInterval(timer))
}
