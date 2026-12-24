import {
  DEFAULT_CUE,
  parseStageCue,
  stageChannelName,
  type StageCue,
  type StageMessage,
} from '~/lib/stageLink'

const ALIVE_INTERVAL_MS = 1_000
const SILENT_AFTER_MS = 3_500

/**
 * Links the director's window with the big screen on the same computer. It does not need the
 * server, and a reloaded big screen returns to the last cue.
 */
export function useStageLink(matchId: string, role: 'director' | 'stage') {
  const cue = shallowRef<StageCue>(DEFAULT_CUE)
  const connected = ref(false)
  const showing = ref('')
  const storageKey = stageChannelName(matchId)
  let channel: BroadcastChannel | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let lastAlive = 0

  function post(message: StageMessage) {
    channel?.postMessage(message)
  }

  function send(next: Omit<StageCue, 'id'>) {
    // Built from the read-only cue, `next` may hold proxies, which a channel refuses to carry.
    const json = JSON.stringify({ ...next, id: crypto.randomUUID() })
    cue.value = JSON.parse(json) as StageCue
    localStorage.setItem(storageKey, json)
    post({ type: 'cue', cue: cue.value })
  }

  function receive(event: MessageEvent<StageMessage>) {
    const message = event.data
    if (role === 'stage' && message.type === 'cue') {
      const next = parseStageCue(message.cue)
      if (next && next.id !== cue.value.id) cue.value = next
    }
    if (role === 'director') {
      if (message.type === 'hello') post({ type: 'cue', cue: cue.value })
      if (message.type === 'alive' || message.type === 'hello') {
        lastAlive = Date.now()
        connected.value = true
        if (message.type === 'alive') showing.value = message.showing
      }
      if (message.type === 'bye') connected.value = false
    }
  }

  function goodbye() {
    post({ type: 'bye' })
  }

  onMounted(() => {
    try {
      cue.value = parseStageCue(JSON.parse(localStorage.getItem(storageKey) ?? 'null')) ?? cue.value
    } catch {
      localStorage.removeItem(storageKey)
    }
    channel = new BroadcastChannel(storageKey)
    channel.addEventListener('message', receive)
    if (role === 'stage') {
      post({ type: 'hello' })
      timer = setInterval(() => post({ type: 'alive', showing: showing.value }), ALIVE_INTERVAL_MS)
      window.addEventListener('pagehide', goodbye)
    } else {
      timer = setInterval(() => {
        if (connected.value && Date.now() - lastAlive > SILENT_AFTER_MS) connected.value = false
      }, ALIVE_INTERVAL_MS)
    }
  })
  onUnmounted(() => {
    if (role === 'stage') goodbye()
    window.removeEventListener('pagehide', goodbye)
    clearInterval(timer)
    channel?.close()
  })

  return { cue: readonly(cue), connected: readonly(connected), showing, send }
}
