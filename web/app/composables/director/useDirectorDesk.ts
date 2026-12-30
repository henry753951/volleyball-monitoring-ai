import { BOARD_SHORTCUTS } from '~/utils/director/directorScenes'
import { useEventListener } from '@vueuse/core'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { rallyAfter } from '~/utils/stage/stageAfter'
import {
  DEFAULT_COLORS,
  DEFAULT_CUE,
  parsePlayback,
  parseStageScene,
  sameScene,
  type ShownScore,
  type StageControl,
  type StagePlayback,
  type StageScene,
  type StageTransport,
  type TeamColors,
} from '~/lib/stage/stageLink'
import { useAiLayers } from './useAiLayers'
import { useLook } from './useLook'
import { kitsBy, kitsOf, saveKits } from '../match/useMatchKits'
import type { ReelRules } from '~/utils/director/reelRules'
import { useMotionSettings } from '../replay/useMotionSettings'
import { useStageLink } from '../stage/useStageLink'

/** Stepping through rallies with the arrow keys loads only the one where it stops. */
const PREPARE_AFTER_MS = 200
/** What follows a replay is a habit of the director: the next match starts with it. */
const PLAYBACK_KEY = 'vollyai-desk-playback'

/** The state of the director's desk: what is next, what is on air, and how one becomes the other. */
export function useDirectorDesk(matchId: string, match?: () => CoachMatchState['match'] | null) {
  const link = useStageLink(matchId, 'director')
  const ai = useAiLayers()
  const motion = useMotionSettings('stage')
  /** How rallies look: tried out in the preview first, on air with the next take or `apply`. */
  const look = useLook({
    scope: 'stage',
    draft: true,
    read: () => ({ layers: ai.layers.value, motion: motion.value }),
    write: value => {
      ai.apply(value.layers)
      motion.value = value.motion
    },
  })
  watch(link.remote.status, status => status === 'paired' && look.discard())
  const storageKey = `vollyai-desk:${matchId}`
  const next = shallowRef<StageScene>({ kind: 'card' })
  const autoQueued = ref(false)
  let manual = false
  const pickedAt = ref(0)
  const setNumber = ref<number | null>(null)
  const reelSet = ref<number | null>(null)
  let prepareTimer: ReturnType<typeof setTimeout> | undefined

  /** What the rehearsal on the desk shows, while there is no big screen. */
  const rehearsed = shallowRef<StageScene | null>(null)
  const rehearsedDone = shallowRef<StageScene | null>(null)
  /** The rehearsal on the desk, which is controlled like the big screen. */
  const rehearsal = shallowRef<{ control: (value: StageControl) => void } | null>(null)
  const rehearsedTransport = shallowRef<StageTransport | null>(null)
  const transport = computed(() =>
    link.connected.value ? link.transport.value : rehearsedTransport.value,
  )
  function control(value: StageControl) {
    if (link.connected.value) link.control(value)
    else rehearsal.value?.control(value)
  }
  /** What the audience sees, or would see. */
  const air = computed(() =>
    link.connected.value ? (link.air.value.scene as StageScene) : rehearsed.value,
  )

  /** What was played to its end; then the big screen went on by itself. */
  const done = computed(() =>
    link.connected.value
      ? ((link.air.value.done ?? null) as StageScene | null)
      : rehearsedDone.value,
  )

  /** Pressed, but not on air yet. */
  const taken = shallowRef<StageScene | null>(null)
  watch([air, link.failed], () => (taken.value = null))
  // Whatever plays next looks as it was set: only the rally that runs now waits for the button.
  watch(
    () => JSON.stringify([air.value, transport.value?.rallyId ?? null]),
    (_now, before) => {
      if (JSON.parse(before)[0] && look.pending.value) look.apply()
    },
  )

  function prepare() {
    clearTimeout(prepareTimer)
    prepareTimer = setTimeout(() => {
      pickedAt.value = Date.now()
      link.prepare(next.value)
    }, PREPARE_AFTER_MS)
  }
  function choose(scene: StageScene) {
    manual = true
    autoQueued.value = false
    if (sameScene(scene, next.value)) return
    next.value = scene
    pickedAt.value = Date.now() + PREPARE_AFTER_MS
    prepare()
  }
  function take(scene: StageScene = next.value) {
    // The preview goes on air as it is seen; a scene from elsewhere leaves it waiting.
    if (sameScene(scene, next.value)) look.apply()
    // On air already: the same thing once more, from its start. While something else is still
    // loading to replace it, the same button calls that off.
    const loading = taken.value !== null || Boolean(link.health.value?.clipWaiting)
    if (!loading && air.value && sameScene(scene, air.value) && transport.value?.kind !== 'still') {
      control({ action: 'again' })
      return
    }
    taken.value = air.value && sameScene(scene, air.value) ? null : scene
    const { cue } = link
    // The programme goes on after anything else, until the live picture is asked for.
    const automatic = scene.kind === 'auto' || (cue.value.automatic && scene.kind !== 'live')
    link.send({ ...cue.value, scene, automatic, sceneId: crypto.randomUUID() })
  }
  /** The first press prepares, the second puts it on air. */
  function pick(scene: StageScene) {
    if (sameScene(scene, next.value)) take(scene)
    else choose(scene)
  }
  /** What the boards show instead of the counted score; null goes back to that. */
  function setScore(score: ShownScore | null) {
    link.send({ ...link.cue.value, score })
  }
  /** Everywhere at once: the stars in the list, the reel of the desk and that of the big screen. */
  function setReelRules(reel: ReelRules) {
    link.send({ ...link.cue.value, reel })
  }
  function setPlayback(change: Partial<StagePlayback>) {
    const { cue } = link
    link.send({ ...cue.value, playback: { ...cue.value.playback, ...change } })
    try {
      const { after, matchEnd } = cue.value.playback
      localStorage.setItem(PLAYBACK_KEY, JSON.stringify({ after, matchEnd }))
    } catch {
      // Without storage only the next match starts without it.
    }
  }
  /** The match that is played back goes on from this rally. */
  function startFrom(rallyId: string) {
    link.send({ ...link.cue.value, start: { rallyId, id: crypto.randomUUID() } })
  }
  function setCorner(corner: 'left' | 'right' | 'off') {
    const { cue } = link
    link.send({
      ...cue.value,
      scorebug: corner !== 'off',
      corner: corner === 'off' ? cue.value.corner : corner,
    })
  }
  let savingKits = 0
  function setColor(side: keyof TeamColors, color: string) {
    const colors = { ...kitsOf(matchId, link.cue.value.colors), [side]: color }
    link.send({ ...link.cue.value, colors })
    // The other devices; without the right to write they stay on this computer.
    savingKits += 1
    saveKits(matchId, colors)
      .catch(cause => {
        console.warn('[kits]', cause)
        toast.error('顏色只存在這台電腦')
      })
      .finally(() => (savingKits -= 1))
  }
  // Somebody gave the colours back to the shirts: what was chosen here is over too.
  watch(
    () => kitsBy(matchId),
    (by, before) => {
      // A refused change is taken back too; that is not somebody giving them back.
      if (!savingKits && before === 'person' && by !== 'person')
        link.send({ ...link.cue.value, colors: DEFAULT_COLORS })
    },
    { flush: 'sync' },
  )
  const cueState = (scene: StageScene) => ({
    next: sameScene(scene, next.value),
    air: air.value !== null && sameScene(scene, air.value),
  })

  // A replay that ended is no longer loaded; it stays "next", so it is loaded again.
  watch(air, (now, before) => {
    if (now && sameScene(now, next.value)) {
      manual = false
      autoQueued.value = false
    }
    if (before && now && sameScene(before, next.value) && !sameScene(now, next.value)) prepare()
  })

  onMounted(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
      next.value = parseStageScene(stored?.next) ?? next.value
      manual = stored?.manual ?? next.value.kind !== 'card'
      if (air.value && sameScene(air.value, next.value)) manual = false
      if (typeof stored?.setNumber === 'number') setNumber.value = stored.setNumber
      if (typeof stored?.reelSet === 'number') reelSet.value = stored.reelSet
    } catch {
      // Without storage the desk only starts from the beginning.
    }
    prepare()
    try {
      const habit = JSON.parse(localStorage.getItem(PLAYBACK_KEY) ?? 'null')
      // Nothing has been sent for this match yet.
      if (habit && link.cue.value.id === DEFAULT_CUE.id)
        link.send({ ...link.cue.value, playback: parsePlayback(habit) })
    } catch {
      // As above.
    }
    watch([next, setNumber, reelSet, autoQueued], () => {
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({
            next: next.value,
            manual,
            setNumber: setNumber.value,
            reelSet: reelSet.value,
          }),
        )
      } catch {
        // As above.
      }
    })
    // Follow the picture actually on air, including automatic advances. A
    // button press or a pending take is never replaced by a background update.
    watch(
      () => {
        const scene = air.value
        const cue = link.cue.value
        if (scene?.kind !== 'rally' || cue.playback.after !== 'next') return null
        if (cue.automatic) return null
        const current = match?.()
        return current && rallyAfter(current, scene)
      },
      scene => {
        if (!scene || manual || taken.value || (autoQueued.value && sameScene(next.value, scene)))
          return
        clearTimeout(prepareTimer)
        autoQueued.value = true
        next.value = scene
        pickedAt.value = Date.now()
        link.prepare(scene)
      },
      { immediate: true, flush: 'post' },
    )
  })
  onUnmounted(() => clearTimeout(prepareTimer))

  return {
    link,
    look,
    next,
    autoQueued,
    pickedAt,
    air,
    taken,
    done,
    rehearsed,
    rehearsedDone,
    rehearsal,
    rehearsedTransport,
    transport,
    control,
    setNumber,
    reelSet,
    choose,
    pick,
    take,
    setScore,
    setCorner,
    setPlayback,
    setReelRules,
    startFrom,
    setColor,
    cueState,
  }
}
export type DirectorDesk = ReturnType<typeof useDirectorDesk>

export interface DirectorKeys {
  take: () => void
  live: () => void
  board: (index: number) => void
  layer: (key: LayerKey) => void
  scenario: (index: number) => void
  /** Puts the tried out look on air, without another scene. */
  applyLook: () => void
  undoLook: () => void
  /** The set before or after. */
  set: (step: -1 | 1) => void
  /** The rally before or after; false when there are no rallies on screen. */
  rally: (step: -1 | 1) => boolean
  latest: () => void
  /** Stops what is on air, or lets it go on. */
  toggle: () => void
  restart: () => void
  help: () => void
  /** Closes what lies over the desk; false when there was nothing. */
  close: () => boolean
}

/** The scenarios, and 我的. */
export const SCENARIO_KEYS = 'qwet'
export const LAYER_KEYS = {
  a: 'on',
  b: 'ball',
  p: 'boxes',
  n: 'names',
  c: 'court',
  v: 'speed',
  f: 'lines',
} as const
export type LayerKey = (typeof LAYER_KEYS)[keyof typeof LAYER_KEYS]

/** Keys work wherever the focus is, except where the key means something of its own. */
export function useDirectorKeys(keys: DirectorKeys) {
  /*
   * A button keeps the space bar only for someone who went there with the keyboard. After the mouse
   * the keys belong to the desk, also when a list or a menu closes and gives its button the focus.
   */
  let byMouse = false
  /** Something lies over the desk; it may be gone again when the key arrives here. */
  let covered = false
  useEventListener('pointerdown', () => (byMouse = true), { capture: true })
  useEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key === 'Tab') byMouse = false
      covered = document.querySelector('[role="dialog"], [role="listbox"]') !== null
    },
    { capture: true },
  )
  useEventListener('focusin', (event: FocusEvent) => {
    const { target } = event
    if (byMouse && target instanceof HTMLButtonElement && target.closest('main')) target.blur()
  })
  useEventListener('keydown', (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const target = event.target instanceof Element ? event.target : null
    // The line of the clip is an input too, but nobody types there.
    if (target?.closest('input:not([type="range"]), textarea, select, [contenteditable="true"]'))
      return
    const key = event.key.toLowerCase()
    // Menus and dialogs lie outside the desk and keep their keys; a pause must work at any time.
    const pauses = byMouse && (key === ' ' || key === 'r') && target?.closest('.ui-popover')
    if (target?.closest('[role="dialog"], [role="menu"]') && !pauses) return
    const done = () => event.preventDefault()

    if (key === 'enter') {
      // The take key belongs to the library and the monitors; a link or switch keeps its Enter.
      if (target?.closest('a, [role="switch"], [data-own-enter]')) return
      done()
      keys.take()
    } else if (key === ' ') {
      if (!byMouse && target?.closest('a, button, [role="switch"]')) return
      done()
      keys.toggle()
    } else if (key === 'r') {
      done()
      keys.restart()
    } else if (key === 'escape') {
      if (covered) return
      done()
      if (!keys.close()) keys.live()
    } else if (key.length === 1 && BOARD_SHORTCUTS.includes(key)) {
      done()
      keys.board(BOARD_SHORTCUTS.indexOf(key))
    } else if (key in LAYER_KEYS) {
      done()
      keys.layer(LAYER_KEYS[key as keyof typeof LAYER_KEYS])
    } else if (key.length === 1 && SCENARIO_KEYS.includes(key)) {
      done()
      keys.scenario(SCENARIO_KEYS.indexOf(key))
    } else if (key === 's') {
      done()
      keys.applyLook()
    } else if (key === 'z') {
      done()
      keys.undoLook()
    } else if (key === '[' || key === ']') {
      done()
      keys.set(key === '[' ? -1 : 1)
    } else if (key === 'arrowleft' || key === 'arrowright') {
      if (target?.closest('[role="tablist"]')) return
      if (keys.rally(key === 'arrowleft' ? -1 : 1)) done()
    } else if (key === 'l') {
      done()
      keys.latest()
    } else if (event.key === '?') {
      done()
      keys.help()
    }
  })
}
