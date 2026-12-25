import { useEventListener } from '@vueuse/core'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  parseStageScene,
  sameScene,
  type StagePlayback,
  type StageScene,
  type TeamColors,
} from '~/lib/stageLink'
import { useStageLink } from './useStageLink'

/** A double click by mistake must not go on air. */
const SECOND_PRESS_MS = 350
/** Stepping through rallies with the arrow keys loads only the one where it stops. */
const PREPARE_AFTER_MS = 200

/** The state of the director's desk: what is next, what is on air, and how one becomes the other. */
export function useDirectorDesk(matchId: string) {
  const link = useStageLink(matchId, 'director')
  const storageKey = `vollyai-desk:${matchId}`
  const next = shallowRef<StageScene>({ kind: 'card' })
  const pickedAt = ref(0)
  const setNumber = ref<number | null>(null)
  const reelSet = ref<number | null>(null)
  let prepareTimer: ReturnType<typeof setTimeout> | undefined
  let pressedAt = 0

  /** What the audience sees; nothing while there is no big screen. */
  const air = computed(() => (link.connected.value ? (link.air.value.scene as StageScene) : null))

  function prepare() {
    clearTimeout(prepareTimer)
    prepareTimer = setTimeout(() => {
      pickedAt.value = Date.now()
      link.prepare(next.value)
    }, PREPARE_AFTER_MS)
  }
  function choose(scene: StageScene) {
    if (sameScene(scene, next.value)) return
    next.value = scene
    pickedAt.value = Date.now() + PREPARE_AFTER_MS
    prepare()
  }
  function take(scene: StageScene = next.value) {
    link.send({ ...link.cue.value, scene, sceneId: crypto.randomUUID() })
  }
  /** The first press prepares, the second puts it on air. */
  function pick(scene: StageScene) {
    const now = performance.now()
    const again = sameScene(scene, next.value)
    if (again && now - pressedAt >= SECOND_PRESS_MS) take(scene)
    else choose(scene)
    pressedAt = now
  }
  function setAutoReplay(autoReplay: boolean) {
    link.send({ ...link.cue.value, autoReplay })
  }
  function setPlayback(change: Partial<StagePlayback>) {
    const { cue } = link
    link.send({ ...cue.value, playback: { ...cue.value.playback, ...change } })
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
  function setColor(side: keyof TeamColors, color: string) {
    link.send({ ...link.cue.value, colors: { ...link.cue.value.colors, [side]: color } })
  }
  const cueState = (scene: StageScene) => ({
    next: sameScene(scene, next.value),
    air: air.value !== null && sameScene(scene, air.value),
  })

  // A replay that ended is no longer loaded; it stays "next", so it is loaded again.
  watch(air, (now, before) => {
    if (before && now && sameScene(before, next.value) && !sameScene(now, next.value)) prepare()
  })

  onMounted(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
      next.value = parseStageScene(stored?.next) ?? next.value
      if (typeof stored?.setNumber === 'number') setNumber.value = stored.setNumber
      if (typeof stored?.reelSet === 'number') reelSet.value = stored.reelSet
    } catch {
      // Without storage the desk only starts from the beginning.
    }
    prepare()
    watch([next, setNumber, reelSet], () => {
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({
            next: next.value,
            setNumber: setNumber.value,
            reelSet: reelSet.value,
          }),
        )
      } catch {
        // As above.
      }
    })
  })
  onUnmounted(() => clearTimeout(prepareTimer))

  return {
    link,
    next,
    pickedAt,
    air,
    setNumber,
    reelSet,
    choose,
    pick,
    take,
    setAutoReplay,
    setCorner,
    setPlayback,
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
  layer: (key: 'on' | 'ball' | 'boxes' | 'names') => void
  /** The set before or after. */
  set: (step: -1 | 1) => void
  /** The rally before or after; false when there are no rallies on screen. */
  rally: (step: -1 | 1) => boolean
  latest: () => void
  help: () => void
  /** Closes what lies over the desk; false when there was nothing. */
  close: () => boolean
}

const LAYER_KEYS = { a: 'on', b: 'ball', p: 'boxes', n: 'names' } as const

/** Keys work wherever the focus is, except where the key means something of its own. */
export function useDirectorKeys(keys: DirectorKeys) {
  useEventListener('keydown', (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
    // Menus and dialogs lie outside the desk and keep all their keys.
    if (target?.closest('[role="dialog"], [role="menu"]')) return
    const key = event.key.toLowerCase()
    const done = () => event.preventDefault()

    if (key === 'enter') {
      // The take key belongs to the library and the monitors; a link or switch keeps its Enter.
      if (target?.closest('a, [role="switch"], [data-own-enter]')) return
      done()
      keys.take()
    } else if (key === ' ') {
      if (target?.closest('a, button, [role="switch"]')) return
      done()
      keys.take()
    } else if (key === 'escape') {
      done()
      if (!keys.close()) keys.live()
    } else if (key >= '1' && key <= '7') {
      done()
      keys.board(Number(key) - 1)
    } else if (key in LAYER_KEYS) {
      done()
      keys.layer(LAYER_KEYS[key as keyof typeof LAYER_KEYS])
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
