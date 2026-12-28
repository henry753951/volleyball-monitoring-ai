import { onScopeDispose, watch } from 'vue'

/** Fractional display position only. Events, identity and editing stay on the presented sample. */
export function motionFrameTime(
  video: HTMLVideoElement | null | undefined,
  frame: number,
  timeline: readonly string[] | null | undefined,
  fps?: number,
  /** A shot is also held between two samples, so a hold neither jumps back nor forward. */
  target: 'sample' | 'camera' | 'shot' = 'sample',
) {
  if (!video || video.seeking || frame < 0) return frame
  if (target !== 'shot' && (video.paused || video.ended)) return frame
  const seconds = video.currentTime
  if (!Number.isFinite(seconds)) return frame
  let fraction = 0
  if (timeline?.length) {
    const start = Number(timeline[frame])
    // A presentation callback can precede the media clock by a refresh. Sample the
    // previous interval then, using its own duration (important for variable FPS).
    const delta = seconds * 1e6 - start
    const duration =
      delta < 0 ? start - Number(timeline[frame - 1]) : Number(timeline[frame + 1]) - start
    if (!Number.isFinite(duration) || duration <= 0) return frame
    fraction = delta / duration
    // A late decoder notification must not stall the precomputed follow path.
    // Only the camera may read one further interval. Poses still use the
    // immediate neighbour and cannot bridge an identity change this way.
    if (target === 'camera' && Math.abs(fraction) > 1) {
      const direction = Math.sign(fraction)
      const next = Number(timeline[frame + direction])
      const other = Number(timeline[frame + 2 * direction])
      const span = (other - next) * direction
      if (Number.isFinite(span) && span > 0) fraction = direction + (seconds * 1e6 - next) / span
      else fraction = direction
    }
  } else if (fps && Number.isFinite(fps) && fps > 0) {
    fraction = seconds * fps - frame
  }
  const limit = target === 'camera' ? 2 : 1
  return Math.max(0, frame + Math.max(-limit, Math.min(limit, fraction)))
}

/** Combine media callbacks, props and resize events into at most one draw per display refresh.
 * Only moving views run continuously. Paused shots (including the orbit) repaint on demand. */
export function useMotionPaint(options: {
  video: () => HTMLVideoElement | null | undefined
  continuous: () => boolean
  paint: () => void
}) {
  let pending: number | undefined
  let waiting = false
  let stopped = false
  function cancel() {
    if (pending !== undefined) cancelAnimationFrame(pending)
    pending = undefined
  }
  function invalidate() {
    if (stopped || pending !== undefined || typeof document === 'undefined' || document.hidden)
      return
    pending = requestAnimationFrame(draw)
  }
  function draw() {
    pending = undefined
    if (stopped || document.hidden) return
    options.paint()
    const v = options.video()
    if (
      v &&
      !waiting &&
      !v.paused &&
      !v.ended &&
      !v.seeking &&
      v.readyState >= 2 &&
      options.continuous()
    )
      invalidate()
  }
  function visibility() {
    if (document.hidden) cancel()
    else invalidate()
  }
  function onMedia(event: Event) {
    waiting = event.type === 'waiting' || event.type === 'seeking'
    invalidate()
  }
  const events = [
    'play',
    'playing',
    'pause',
    'waiting',
    'seeking',
    'seeked',
    'loadeddata',
    'canplay',
    'ended',
    'emptied',
  ]
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility)
  watch(
    options.video,
    (element, _, cleanup) => {
      waiting = false
      for (const name of events) element?.addEventListener(name, onMedia)
      cleanup(() => {
        for (const name of events) element?.removeEventListener(name, onMedia)
      })
      invalidate()
    },
    { immediate: true, flush: 'post' },
  )
  watch(options.continuous, invalidate, { flush: 'post' })
  onScopeDispose(() => {
    stopped = true
    cancel()
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', visibility)
  })
  // An impact hold already has a display callback. A second queued callback
  // there would alternate between updating the camera and drawing it.
  function paintNow() {
    cancel()
    draw()
  }
  return Object.assign(invalidate, { paintNow })
}
