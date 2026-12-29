import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { POINT_RESULT_MS } from '~/utils/replay/pointPlay'
import { requestMediaPause, requestMediaPlay } from '~/utils/media/mediaPlaybackIntent'
import { HOLD_MS, SLOW_RATE } from '~/utils/replay/highlightScript'
import { pickRallyHighlight, type RallyHighlight } from '~/utils/replay/rallyHighlight'
import { closeUpAt, followTempo, holdFilm, replayWindow } from '~/utils/stage/stageCloseUp'
import type { MotionFrame, MotionOptions } from '~/utils/replay/motionLayers'
import type { ReplayClock } from '~/utils/replay/replayClock'
import type { ReplayTouch } from '~/utils/replay/replayTouches'

/** The last picture is seen for a moment before the result covers it. */
const BREATH_MS = 500

const PLAYBACK_FAILED = '片段無法播放'

export interface HighlightPlayer {
  video: Readonly<Ref<HTMLVideoElement | null>>
  run: Readonly<Ref<string | null>>
  eligible?: () => ((touch: ReplayTouch) => boolean) | null
  /** Somebody got the point: it is told after every rally, also after one without a highlight. */
  decided?: () => boolean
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
  hit: RallyHighlight
  /** The twin had its chance: it came up in time or stays away. */
  settled: boolean
  held: boolean
  struck: boolean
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
    if (hasMotion.value === false) return '沒有動作資料'
    if (ended.value && finishedNote.value) return finishedNote.value
    if (!frames.value.length) return '動作資料還沒到'
    // Readiness is only checked where the twin takes over. One that loads on approach is normal.
    if (player.reprise() === 'orbit' && fallback.value) return '沒有 3D 畫面'
    if (active.value || hit.value) return ''
    const contacts = player.touches.value.filter(
      t => !t.landing && ['attack', 'serve', 'block'].includes(t.group),
    )
    if (!contacts.length) return '沒有攻擊、攔網或發球'
    return '不是贏球的一擊'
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
    const at = Math.max(session.hit.script.start, clock.seconds.value)
    return closeUpAt(session.hit, at, {
      impact: impact.value,
      struck: session.struck || undefined,
    })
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
    const session = active.value
    if (!value && session?.settled && !(clock.seconds.value >= session.hit.script.back))
      fallback.value = true
  }
  const resultVisible = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let telling = false
  function cancel() {
    clearTimeout(timer)
    telling = false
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
      if (completed && player.eligible?.()) return tell()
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
  /** The last picture stays while the result is on it. */
  function tell() {
    clearTimeout(timer)
    telling = true
    timer = setTimeout(() => {
      resultVisible.value = true
      timer = setTimeout(() => {
        telling = false
        resultVisible.value = false
        player.finish()
      }, POINT_RESULT_MS)
    }, BREATH_MS)
  }
  const rates = () => ({ slow: SLOW_RATE, real: Number(rate.value) })
  function resume(session: Session) {
    void requestMediaPlay(session.element).catch(() => {
      if (active.value === session) skip(PLAYBACK_FAILED)
    })
  }
  function start(automatic: boolean) {
    const element = video.value
    const selected = element && replayWindow(hit.value, element.duration)
    if (active.value || !element || element.error || !selected) return false
    const session: Session = {
      element,
      hit: selected,
      settled: false,
      held: false,
      struck: false,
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
    fallback.value = !selected.twin
    element.currentTime = selected.script.start
    followTempo(element, selected.script, rates())
    resume(session)
    return true
  }
  function onEnded() {
    if (clearEndRestore || telling) return
    if (active.value) skip(undefined, true)
    else if (!ended.value && (consumed || !start(true))) {
      // A late response enables a manual replay, but did not arrive in time for this pass.
      if (!consumed && enabled.value && player.run.value && !frames.value.length)
        finishedNote.value = '動作資料太晚到'
      else if (!consumed && hit.value) finishedNote.value = PLAYBACK_FAILED
      if (enabled.value && !consumed && player.decided?.()) tell()
      else player.finish()
    }
  }

  // The film is held at the contact. The transport still controls the camera itself.
  function animate() {
    const session = active.value
    if (!session || impact.value === undefined) return
    const startTime = performance.now() - impact.value * HOLD_MS
    function tick(now: number) {
      if (!session || session !== active.value) return
      if (now - startTime < HOLD_MS) {
        impact.value = Math.max(0, (now - startTime) / HOLD_MS)
        raf = requestAnimationFrame(tick)
        return
      }
      raf = 0
      session.struck = true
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
  watch([clock.frame, clock.seconds], ([, seconds]) => {
    const session = active.value
    if (!session || session.element.seeking || session.element.paused) return
    const { element, hit } = session
    const { script } = hit
    // The renderer may still be loading, or this rally may not have a usable camera registration.
    // Decided once: a late twin, or a mode that is changed now, must not cut in.
    if (!session.settled && seconds >= script.twin) {
      session.settled = true
      if (slow.value || !canOrbit) fallback.value = true
    }
    if (seconds >= script.end) skip(undefined, true)
    else if (!session.held && seconds >= script.decide) {
      session.held = true
      impact.value = 0
      requestMediaPause(element)
      holdFilm(element, hit)
      animate()
    } else followTempo(element, script, rates())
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
  watch(playing, value => {
    if (value && telling) cancel()
  })
  onScopeDispose(cancel)
  return {
    highlight,
    resultVisible,
    enabled,
    slow,
    wide: computed(() => automaticEnd.value && !active.value),
    highlightRate: SLOW_RATE,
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
