import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { requestMediaPause, requestMediaPlay } from '~/utils/mediaPlaybackIntent'
import {
  HIGHLIGHT_RATE,
  IMPACT_MS,
  highlightWindow,
  pickRallyHighlight,
} from '~/utils/rallyHighlight'
import { closeUpAt } from '~/utils/stageCloseUp'
import type { MotionFrame } from '~/utils/motionLayers'
import type { ReplayClock } from '~/utils/replayClock'
import type { ReplayTouch } from '~/utils/replayTouches'

interface HighlightPlayer {
  video: Readonly<Ref<HTMLVideoElement | null>>
  run: Readonly<Ref<string | null>>
  touches: Readonly<Ref<readonly ReplayTouch[]>>
  clock: ReplayClock
  fps: Readonly<Ref<number>>
  clipTimeUs?: () => readonly string[] | undefined
  auto: () => boolean
  rate: Ref<string>
  playing: Ref<boolean>
  ended: Ref<boolean>
  finish: () => void
}

interface Session {
  element: HTMLVideoElement
  start: number
  end: number
  hit: ReplayTouch & { trackId: number }
  held: boolean
  /** A manual preview returns to where the viewer was. Only automatic ones advance a playlist. */
  previous: { seconds: number; playing: boolean; ended: boolean } | null
}

/** A short reprise on the same video and presentation clock. Never seek a new rally for an old run. */
export function useRallyHighlight(player: HighlightPlayer) {
  const { video, clock, rate, playing, ended } = player
  const frames = shallowRef<MotionFrame[]>([])
  const hit = computed(() =>
    pickRallyHighlight(player.touches.value, frames.value, player.fps.value, player.clipTimeUs?.()),
  )
  const active = shallowRef<Session | null>(null)
  const impact = ref<number>()
  let raf = 0
  // Scrubbing out of an automatic reprise must not start another when that same pass ends.
  let consumed = false
  const highlight = computed(() => {
    const session = active.value
    if (!session) return null
    const { start, end, hit } = session
    return {
      trackId: hit.trackId,
      progress:
        impact.value !== undefined
          ? 0.5
          : (closeUpAt(hit, clock.seconds.value, start, end)?.progress ?? 0),
      impact: impact.value,
    }
  })

  function ready(value: MotionFrame[]) {
    frames.value = value
    if (!value.length) skip()
  }
  function cancel() {
    const session = active.value
    if (!session) return
    active.value = null
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    impact.value = undefined
    session.element.playbackRate = Number(rate.value)
    playing.value = !session.element.paused
  }
  function skip() {
    const session = active.value
    if (!session) return
    const { element, previous } = session
    cancel()
    requestMediaPause(element)
    playing.value = false
    if (!previous) return player.finish()
    if (previous.ended) ended.value = true
    else if (!element.error) {
      element.currentTime = previous.seconds
      if (previous.playing) void requestMediaPlay(element).catch(() => undefined)
    }
  }
  function resume(session: Session) {
    void requestMediaPlay(session.element).catch(() => {
      if (active.value === session) skip()
    })
  }
  function start(automatic: boolean) {
    const element = video.value
    const selected = hit.value
    if (
      active.value ||
      !element ||
      element.error ||
      !selected ||
      !Number.isFinite(element.duration) ||
      selected.seconds >= element.duration
    )
      return false
    const session: Session = {
      element,
      hit: selected,
      held: false,
      ...highlightWindow(selected.seconds, element.duration, selected.bounds),
      previous: automatic
        ? null
        : { seconds: element.currentTime, playing: !element.paused, ended: ended.value },
    }
    active.value = session
    if (automatic) consumed = true
    ended.value = false
    element.playbackRate = HIGHLIGHT_RATE
    element.currentTime = session.start
    resume(session)
    return true
  }
  function onEnded() {
    if (active.value) skip()
    else if (!ended.value && (consumed || !player.auto() || !start(true))) player.finish()
  }

  // The media is paused for the orbit. The transport still controls the animation itself.
  function animate() {
    const session = active.value
    if (!session || impact.value === undefined) return
    const startTime = performance.now() - impact.value * IMPACT_MS
    function tick(now: number) {
      if (!session || session !== active.value) return
      if (now - startTime < IMPACT_MS) {
        impact.value = Math.max(0, (now - startTime) / IMPACT_MS)
        raf = requestAnimationFrame(tick)
        return
      }
      raf = 0
      impact.value = undefined
      resume(session)
    }
    raf = requestAnimationFrame(tick)
  }
  function toggleImpact() {
    if (impact.value === undefined) return false
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
      playing.value = false
    } else {
      playing.value = true
      animate()
    }
    return true
  }
  function onPause() {
    if (impact.value === undefined) playing.value = false
  }
  watch([clock.frame, clock.seconds], ([frame, seconds]) => {
    const session = active.value
    if (!session || session.element.seeking || session.element.paused) return
    if (!session.held && frame >= session.hit.frame) {
      session.held = true
      impact.value = 0
      requestMediaPause(session.element)
      // A dropped frame or timeupdate fallback may have passed contact. Seek back to the hit.
      if (frame !== session.hit.frame) {
        // Seek inside the frame, avoiding a browser rounding a timestamp to its predecessor.
        session.element.currentTime = session.hit.seconds + 0.25 / player.fps.value
      }
      animate()
    } else if (seconds >= session.end) skip()
  })
  watch(ended, done => {
    if (done) consumed = false
  })
  watch(player.run, () => {
    consumed = false
    cancel()
    frames.value = []
  })
  watch(video, cancel)
  watch(player.auto, enabled => {
    if (!enabled && active.value?.previous === null) skip()
  })
  onScopeDispose(cancel)
  return {
    highlight,
    ready,
    onPause,
    onEnded,
    skip,
    cancel,
    toggleImpact,
    available: computed(() => !!hit.value),
    replayHighlight: () => start(false),
  }
}
