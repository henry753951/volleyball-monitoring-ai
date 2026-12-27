import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { POINT_RESULT_MS } from '~/utils/pointPlay'
import { requestMediaPause, requestMediaPlay } from '~/utils/mediaPlaybackIntent'
import {
  IMPACT_MS,
  highlightWindow,
  pickRallyHighlight,
  type RallyHighlight,
} from '~/utils/rallyHighlight'
import { closeUpAt, highlightAt, startBlockTempo } from '~/utils/stageCloseUp'
import type { MotionFrame, MotionOptions } from '~/utils/motionLayers'
import type { ReplayClock } from '~/utils/replayClock'
import type { ReplayTouch } from '~/utils/replayTouches'

const HIGHLIGHT_RATE = 0.4
const PLAYBACK_FAILED = '這球的重播片段無法播放'

export interface HighlightPlayer {
  video: Readonly<Ref<HTMLVideoElement | null>>
  run: Readonly<Ref<string | null>>
  eligible?: () => ((touch: ReplayTouch) => boolean) | null
  touches: Readonly<Ref<readonly ReplayTouch[]>>
  clock: ReplayClock
  fps: Readonly<Ref<number>>
  clipTimeUs?: () => readonly string[] | undefined
  reprise: () => MotionOptions['reprise']
  rate: Ref<string>
  playing: Ref<boolean>
  ended: Ref<boolean>
  finish: () => void
}

interface Session {
  element: HTMLVideoElement
  start: number
  end: number
  hit: RallyHighlight
  passedHit: boolean
  releaseTempo?: () => void
  /** A manual preview returns to where the viewer was. Only automatic ones advance a playlist. */
  previous: { seconds: number; playing: boolean; ended: boolean } | null
}

/** A short reprise on the same video and presentation clock. Never seek a new rally for an old run. */
export function useRallyHighlight(player: HighlightPlayer) {
  const { video, clock, rate, playing, ended } = player
  const frames = shallowRef<MotionFrame[]>([])
  const hasMotion = ref<boolean>()
  const finishedNote = ref('')
  // Old saved autoHighlight preferences do not opt the viewer into a replay.
  const enabled = computed(() => player.reprise() === 'slow' || player.reprise() === 'orbit')
  let canOrbit = false
  const fallback = ref(false)
  const slow = computed(() => player.reprise() === 'slow' || fallback.value)
  const hit = computed(() =>
    enabled.value && player.run.value
      ? pickRallyHighlight(
          player.touches.value,
          frames.value,
          player.fps.value,
          player.clipTimeUs?.(),
          player.eligible ? (player.eligible() ?? (() => false)) : undefined,
        )
      : null,
  )
  const active = shallowRef<Session | null>(null)
  const repriseNote = computed(() => {
    if (!enabled.value || !player.run.value) return ''
    if (player.eligible && !player.eligible()) return ''
    if (hasMotion.value === false) return '這球沒有動作資料，略過重播'
    if (ended.value && finishedNote.value) return finishedNote.value
    if (!frames.value.length) return '尚未收到動作資料'
    // Readiness is only checked at impact. A renderer loading on approach is normal.
    if (player.reprise() === 'orbit' && fallback.value) return '3D 環繞未能顯示，改用放大慢動作'
    if (active.value || hit.value) return ''
    const contacts = player.touches.value.filter(
      t => !t.landing && ['attack', 'serve', 'block'].includes(t.group),
    )
    if (!contacts.length) return '未偵測到攻擊、攔網或發球，略過重播'
    if (!contacts.some(t => t.trackId != null)) return '找不到擊球球員，略過重播'
    return '擊球時的連續動作資料不足，略過重播'
  })
  const impact = ref<number>()
  let raf = 0
  let clearEndRestore: (() => void) | undefined
  // A manual preview or a scrub out of a reprise also counts for this pass.
  const automaticEnd = ref(false)
  let consumed = false
  const highlight = computed(() => {
    const session = active.value
    if (!session) return null
    const { start, end, hit } = session
    if (impact.value !== undefined) return highlightAt(hit, 0.5, impact.value)
    const shot = closeUpAt(hit, clock.seconds.value, start, end) ?? highlightAt(hit, 0)
    return { ...shot, timing: { start, hit: hit.seconds, end } }
  })

  function ready(value: MotionFrame[]) {
    frames.value = value
    if (value.length) hasMotion.value = true
    if (!value.length) {
      canOrbit = false
      skip()
    }
  }
  function orbitReady(value: boolean) {
    canOrbit = value
    if (!value && impact.value !== undefined) fallback.value = true
  }
  const resultVisible = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  function cancel() {
    clearTimeout(timer)
    resultVisible.value = false
    clearEndRestore?.()
    automaticEnd.value = false
    const session = active.value
    if (!session) return
    active.value = null
    fallback.value = false
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    impact.value = undefined
    session.releaseTempo?.()
    session.element.playbackRate = Number(rate.value)
    playing.value = !session.element.paused
  }
  function skip(notice?: string, completed = false) {
    const session = active.value
    if (!session) return
    const { element, previous } = session
    if (!previous || previous.ended) finishedNote.value = notice ?? repriseNote.value
    // During the orbit the video itself is paused even while its animation plays.
    const pausedByViewer = !playing.value && !element.ended
    const returnWide = !previous || (previous.ended && automaticEnd.value)
    cancel()
    automaticEnd.value = returnWide
    requestMediaPause(element)
    playing.value = false
    if (!previous) {
      // Leave the last wide shot on screen. Seeking the media to its duration here
      // can trigger a second ended event while the playlist opens the next clip.
      if (completed && player.eligible?.()) {
        resultVisible.value = true
        timer = setTimeout(() => {
          resultVisible.value = false
          player.finish()
        }, POINT_RESULT_MS)
        return
      }
      return player.finish()
    }
    if (element.error) return
    if (previous.ended) {
      // The player's seeking handler clears ended. Restore it only for our own seek.
      const restore = () => {
        clearEndRestore?.()
        if (Math.abs(element.currentTime - previous.seconds) < 0.001) ended.value = true
      }
      element.addEventListener?.('seeked', restore, { once: true })
      clearEndRestore = () => {
        element.removeEventListener?.('seeked', restore)
        clearEndRestore = undefined
      }
      ended.value = true
    }
    element.currentTime = previous.seconds
    if (previous.playing && !previous.ended && !pausedByViewer)
      void requestMediaPlay(element).catch(() => undefined)
  }
  function resume(session: Session) {
    void requestMediaPlay(session.element).catch(() => {
      if (active.value === session) skip(PLAYBACK_FAILED)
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
      passedHit: false,
      ...highlightWindow(selected.seconds, element.duration, selected.bounds),
      previous: automatic
        ? null
        : {
            seconds: ended.value && !automaticEnd.value ? element.duration : element.currentTime,
            playing: !element.paused,
            ended: ended.value,
          },
    }
    clearEndRestore?.()
    finishedNote.value = ''
    active.value = session
    consumed = true
    ended.value = false
    element.playbackRate = HIGHLIGHT_RATE
    element.currentTime = session.start
    resume(session)
    return true
  }
  function onEnded() {
    if (clearEndRestore || resultVisible.value) return
    if (active.value) skip(undefined, true)
    else if (!ended.value && (consumed || !start(true))) {
      // A late response enables a manual replay, but did not arrive in time for this pass.
      if (!consumed && enabled.value && player.run.value && !frames.value.length)
        finishedNote.value = '播完時尚未收到動作資料，已略過重播'
      else if (!consumed && hit.value) finishedNote.value = PLAYBACK_FAILED
      player.finish()
    }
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
      session.releaseTempo = startBlockTempo(session.element, session.hit)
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
    // A mode change after contact must never rewind a slow replay for a late orbit.
    const crossed = !session.passedHit && frame >= session.hit.frame
    if (crossed) session.passedHit = true
    // The renderer may still be loading, or this player may not have a usable
    // camera registration. Never stop the video for an invisible animation.
    if (crossed && !slow.value && !canOrbit) fallback.value = true
    if (crossed && !slow.value) {
      impact.value = 0
      requestMediaPause(session.element)
      // A dropped frame or timeupdate fallback may have passed contact. Seek back to the hit.
      if (frame !== session.hit.frame) {
        // Seek inside the frame, avoiding a browser rounding a timestamp to its predecessor.
        session.element.currentTime = session.hit.freezeAt
      }
      animate()
    } else if (seconds >= session.end) skip(undefined, true)
  })
  watch(
    ended,
    done => {
      if (done) consumed = false
      else {
        finishedNote.value = ''
        if (!active.value && !clearEndRestore) automaticEnd.value = false
      }
    },
    { flush: 'sync' },
  )
  watch(player.reprise, () => {
    finishedNote.value = ''
  })
  watch(player.run, () => {
    hasMotion.value = undefined
    finishedNote.value = ''
    consumed = false
    canOrbit = false
    cancel()
    frames.value = []
  })
  watch(video, cancel)
  watch(enabled, on => {
    if (!on) skip()
  })
  watch(slow, useSlow => {
    if (useSlow) active.value?.releaseTempo?.()
    // Switching away from the orbit must release its hold, respecting a manual pause.
    if (!useSlow || !active.value || impact.value === undefined) return
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    impact.value = undefined
    if (playing.value) resume(active.value)
  })
  watch(playing, value => {
    if (value && resultVisible.value) cancel()
  })
  onScopeDispose(cancel)
  return {
    highlight,
    resultVisible,
    enabled,
    slow,
    wide: computed(() => automaticEnd.value && !active.value),
    highlightRate: HIGHLIGHT_RATE,
    ready,
    orbitReady,
    onPause,
    onEnded,
    skip,
    cancel,
    toggleImpact,
    motionFrames: frames,
    hasMotion,
    repriseNote,
    available: computed(() => !!hit.value),
    replayHighlight: () => start(false),
  }
}
