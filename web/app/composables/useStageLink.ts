import { useLocalStorage } from '@vueuse/core'
import { onMounted, onUnmounted, readonly, ref, shallowRef, watch } from 'vue'
import {
  DEFAULT_CUE,
  DEFAULT_LAYERS,
  openingScene,
  parseStageAir,
  parseStageCue,
  parseStageLayers,
  parseStageScene,
  stageChannelName,
  type StageAir,
  type StageControl,
  type StageCue,
  type StageHealth,
  type StageLayers,
  type StageMessage,
  type StagePictureMessage,
  type StageScene,
  type StageTransport,
} from '~/lib/stageLink'
import { AI_LAYERS_KEY } from './useAiLayers'
import { useMotionSettings } from './useMotionSettings'
import { stageMotion, useStageRemote } from './useStageRemote'
import type { MotionOptions } from '~/utils/motionLayers'

const ALIVE_INTERVAL_MS = 1_000
const SILENT_AFTER_MS = 3_500
const ANSWER_WITHIN_MS = 500
/** A director's window asks for the small picture again and again; it stops when that window goes. */
const WATCHED_FOR_MS = 5_000

/**
 * Links tabs locally. Cross-device control starts only on explicit pairing.
 * The stage decides what is on air, including when a replay ends by itself.
 */
export function useStageLink(
  matchId: string,
  role: 'director' | 'stage',
  recordedBroadcast?: () => boolean,
) {
  const cue = shallowRef<StageCue>(DEFAULT_CUE)
  const connected = ref(false)
  const showing = ref('')
  const storageKey = stageChannelName(matchId)
  const airKey = `${storageKey}:air`
  /** What the big screen really shows. */
  const air = shallowRef<StageAir>({ sceneId: '', scene: DEFAULT_CUE.scene, at: 0 })
  const prepared = shallowRef<StageScene | null>(null)
  const layers = shallowRef<StageLayers>(DEFAULT_LAYERS)
  const health = shallowRef<StageHealth | null>(null)
  /** The big screen did not answer the last cue. */
  const unanswered = ref(false)
  /** How long the big screen took to answer the last cue. */
  const answerMs = ref<number | null>(null)
  /** The last scene that could not go on air because its clip cannot be read. */
  const failed = shallowRef<StageScene | null>(null)
  const picture = shallowRef<StagePictureMessage | null>(null)
  /** Null for a big screen that is still open on a version that cannot be controlled. */
  const transport = shallowRef<StageTransport | null>(null)
  let onControl: (control: StageControl) => void = () => undefined
  const settings = useLocalStorage<StageLayers>(
    AI_LAYERS_KEY,
    { ...DEFAULT_LAYERS },
    { initOnMounted: true, mergeDefaults: true },
  )
  const motion = useMotionSettings('stage')
  let channel: BroadcastChannel | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let answerTimer: ReturnType<typeof setTimeout> | undefined
  let lastAlive = 0
  let sentAt = 0
  let watchedAt = 0
  /** A big screen left open on an older version never answers; that is not a fault. */
  let answers = false

  // Never send a remote command to a second screen via the local channel.
  const remoteDesk = () => role === 'director' && relay.active()
  function post(message: StageMessage) {
    if (!remoteDesk()) channel?.postMessage(message)
    relay.send(message)
  }
  /** Taken from the read-only refs, a value may hold proxies, which a channel refuses to carry. */
  const plain = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T
  function store(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Without storage only a reload loses its place.
    }
  }
  function read(key: string): unknown {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null')
    } catch {
      return null
    }
  }

  let receivedMotion = ''
  function applyMotion(value: MotionOptions) {
    receivedMotion = JSON.stringify(value)
    motion.value = value
  }
  function applyLayers(value: StageLayers) {
    layers.value = value
    settings.value = value
    cue.value = { ...cue.value, layers: value }
  }
  const relay = useStageRemote(matchId, role, {
    snapshot: () => ({
      cue: { ...cue.value, layers: layers.value },
      air: air.value,
      prepared: prepared.value,
      showing: showing.value,
      health: health.value,
      transport: transport.value,
      motion: stageMotion(motion.value),
    }),
    follow(value) {
      cue.value = value.cue
      applyLayers(value.cue.layers)
      applyMotion(value.motion)
      prepared.value = value.prepared
      health.value = value.health
      transport.value = value.transport
      failed.value = null
      picture.value = null
      receiveOnDesk({ type: 'alive', air: value.air, showing: value.showing })
    },
    setMotion: applyMotion,
    receive(message) {
      if (role === 'director') return receiveOnDesk(message)
      if (message.type === 'ask') return relay.snapshot()
      const before = cue.value.id
      receiveOnStage(message)
      if (message.type === 'layers' || (message.type === 'cue' && before !== cue.value.id)) {
        applyLayers(layers.value)
        store(storageKey, cue.value)
        // The local desks must also build their next change on the current scene.
        if (message.type === 'cue') channel?.postMessage({ type: 'cue', cue: plain(cue.value) })
      }
    },
    leave() {
      lost()
      cue.value = parseStageCue(read(storageKey)) ?? DEFAULT_CUE
      air.value = parseStageAir(read(airKey)) ?? { sceneId: '', scene: cue.value.scene, at: 0 }
      prepared.value = null
      channel?.postMessage({ type: 'ask' })
    },
  })
  watch(
    motion,
    value => {
      const fromPeer = receivedMotion === JSON.stringify(stageMotion(value))
      receivedMotion = ''
      if (!fromPeer) relay.motion()
    },
    { deep: true },
  )
  function send(next: Omit<StageCue, 'id' | 'takenAt'> & { takenAt?: number }) {
    if (remoteDesk() && relay.remote.status.value !== 'paired') return
    if (!parseStageScene(next.scene)) return
    const taken = next.sceneId !== cue.value.sceneId
    cue.value = plain({
      ...next,
      layers: layers.value,
      id: crypto.randomUUID(),
      takenAt: taken ? Date.now() : cue.value.takenAt,
    })
    if (taken) failed.value = null
    if (!remoteDesk()) store(storageKey, cue.value)
    clearTimeout(answerTimer)
    unanswered.value = false
    if (connected.value && answers)
      answerTimer = setTimeout(() => (unanswered.value = connected.value), ANSWER_WITHIN_MS)
    sentAt = performance.now()
    post({ type: 'cue', cue: cue.value })
  }
  /**
   * The desk can be open in two tabs. All of them keep the newest cue, or one with an old cue would
   * put its scene on air again when the big screen opens or an option changes.
   */
  function follow(value: unknown) {
    const next = parseStageCue(value)
    if (!next || next.id === cue.value.id) return
    clearTimeout(answerTimer)
    unanswered.value = false
    sentAt = 0
    cue.value = { ...next, layers: layers.value }
  }
  /** Loads the picture of a scene on the big screen, so taking it only has to play it. */
  function prepare(scene: StageScene | null) {
    if (scene && !parseStageScene(scene)) return
    prepared.value = scene && plain(scene)
    failed.value = null
    post({ type: 'prepare', scene: prepared.value })
  }

  /* The big screen. */
  function alive() {
    post({ type: 'alive', showing: showing.value, air: plain(air.value) })
  }
  function report(scene: StageScene, done: StageScene | null = null) {
    air.value = {
      sceneId: cue.value.sceneId,
      scene: plain(scene),
      at: Date.now(),
      done: plain(done),
    }
    store(airKey, air.value)
    alive()
  }
  function reportHealth(value: StageHealth) {
    health.value = value
    post({ type: 'health', health: plain(value) })
  }
  function reportFailed(scene: StageScene) {
    post({ type: 'failed', scene: plain(scene) })
  }
  function reportTransport(value: StageTransport) {
    transport.value = value
    post({ type: 'transport', transport: value })
  }
  /** Stops, restarts or moves what is on air. */
  function control(value: StageControl) {
    post({ type: 'control', control: value })
  }
  function sendPicture(value: Omit<StagePictureMessage, 'type'>) {
    post({ type: 'picture', ...value })
  }
  const watched = () => Date.now() - watchedAt < WATCHED_FOR_MS

  function receiveOnStage(message: StageMessage) {
    switch (message.type) {
      case 'cue': {
        const next = parseStageCue(message.cue)
        if (!next) return
        if (next.id !== cue.value.id) {
          cue.value = next
          layers.value = next.layers
        }
        post({ type: 'ack', id: next.id, at: Date.now() })
        return
      }
      case 'prepare':
        prepared.value = parseStageScene(message.scene)
        return
      case 'layers':
        layers.value = parseStageLayers(message.layers)
        return
      case 'ask':
        alive()
        return
      case 'watch':
        watchedAt = Date.now()
        return
      case 'control':
        onControl(message.control)
    }
  }
  function receiveOnDesk(message: StageMessage) {
    switch (message.type) {
      case 'cue':
        follow(message.cue)
        return
      case 'hello':
        // A sleeping tab may have missed the last cue; the stored one is always the newest.
        follow(read(storageKey))
        post({ type: 'cue', cue: cue.value })
        post({ type: 'prepare', scene: prepared.value })
        lastAlive = Date.now()
        connected.value = true
        return
      case 'alive': {
        lastAlive = Date.now()
        connected.value = true
        showing.value = message.showing
        const now = parseStageAir(message.air) ?? {
          sceneId: cue.value.sceneId,
          scene: cue.value.scene,
          at: 0,
        }
        if (JSON.stringify(now) !== JSON.stringify(air.value)) air.value = now
        return
      }
      case 'ack':
        answers = true
        if (message.id !== cue.value.id) return
        clearTimeout(answerTimer)
        unanswered.value = false
        if (sentAt) answerMs.value = Math.round(performance.now() - sentAt)
        sentAt = 0
        return
      case 'health':
        answers = true
        health.value = message.health
        return
      case 'transport':
        transport.value = message.transport
        return
      case 'failed':
        failed.value = parseStageScene(message.scene)
        return
      case 'picture':
        picture.value = message
        return
      case 'bye':
        lost()
    }
  }
  function lost() {
    clearTimeout(answerTimer)
    sentAt = 0
    connected.value = false
    answers = false
    health.value = null
    picture.value = null
    transport.value = null
    unanswered.value = false
  }
  function receive(event: MessageEvent<StageMessage>) {
    if (role === 'stage') {
      const { type } = event.data
      const changed =
        type === 'layers'
          ? JSON.stringify(event.data.layers) !== JSON.stringify(layers.value)
          : type === 'cue' || type === 'prepare'
      receiveOnStage(event.data)
      if (changed) relay.snapshot()
    } else if (!remoteDesk()) receiveOnDesk(event.data)
  }
  function goodbye() {
    post({ type: 'bye' })
  }

  onMounted(() => {
    const saved = parseStageCue(read(storageKey))
    // A recorded broadcast commonly has a scoreboard burned in. Respect every saved choice.
    const stored = saved ?? (recordedBroadcast?.() ? { ...cue.value, scorebug: false } : cue.value)
    if (!saved && recordedBroadcast && !recordedBroadcast()) {
      watch(
        recordedBroadcast,
        recorded => {
          if (recorded && cue.value.id === DEFAULT_CUE.id)
            cue.value = { ...cue.value, scorebug: false }
        },
        { once: true },
      )
    }
    const lastAir = parseStageAir(read(airKey))
    if (role === 'stage') {
      const scene = openingScene(stored, lastAir, Date.now())
      cue.value = { ...stored, scene }
      air.value = { sceneId: stored.sceneId, scene, at: lastAir?.at ?? 0 }
      layers.value = stored.layers
    } else {
      cue.value = stored
      if (lastAir?.sceneId === stored.sceneId) air.value = lastAir
    }
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(storageKey)
      channel.addEventListener('message', receive)
    }
    window.addEventListener('pagehide', relay.remote.disconnect)
    if (role === 'stage') {
      post({ type: 'hello' })
      timer = setInterval(alive, ALIVE_INTERVAL_MS)
      window.addEventListener('pagehide', goodbye)
    } else {
      post({ type: 'ask' })
      timer = setInterval(() => {
        if (connected.value && Date.now() - lastAlive > SILENT_AFTER_MS) {
          if (remoteDesk() && relay.remote.status.value === 'paired') relay.timeoutDesk()
          else lost()
        }
        if (!remoteDesk() && connected.value && !document.hidden) post({ type: 'watch' })
      }, ALIVE_INTERVAL_MS)
    }
  })
  if (role === 'director')
    watch(
      settings,
      value => {
        const next = parseStageLayers(value)
        if (JSON.stringify(next) === JSON.stringify(layers.value)) return
        layers.value = next
        if (!channel && !remoteDesk()) return
        // Stored with the cue, so a reloaded big screen has the same layers.
        cue.value = { ...cue.value, layers: layers.value }
        if (!remoteDesk()) store(storageKey, cue.value)
        post({ type: 'layers', layers: layers.value })
      },
      { immediate: true, deep: true },
    )
  onUnmounted(() => {
    if (role === 'stage') goodbye()
    window.removeEventListener('pagehide', goodbye)
    window.removeEventListener('pagehide', relay.remote.disconnect)
    clearInterval(timer)
    clearTimeout(answerTimer)
    channel?.close()
  })

  return {
    remote: relay.remote,
    cue: readonly(cue),
    connected: readonly(connected),
    air: readonly(air),
    prepared: readonly(prepared),
    layers: readonly(layers),
    health: readonly(health),
    unanswered: readonly(unanswered),
    answerMs: readonly(answerMs),
    failed: readonly(failed),
    picture,
    transport: readonly(transport),
    showing,
    send,
    prepare,
    report,
    reportHealth,
    reportFailed,
    sendPicture,
    reportTransport,
    control,
    onControl: (handler: typeof onControl) => (onControl = handler),
    watched,
  }
}
