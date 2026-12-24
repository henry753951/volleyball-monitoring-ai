const CHECK_MS = 1_000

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
  function check() {
    const now = Date.now()
    const at = video()?.currentTime ?? 0
    // Browsers pause the pictures of a covered window; that is not a stall.
    if (!options.playing() || document.hidden || at !== position) {
      position = at
      movedAt = now
      return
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
