import { onMounted, onUnmounted, ref } from 'vue'
import {
  parseStageAir,
  parseStageCue,
  parseStageScene,
  type StageAir,
  type StageControl,
  type StageCue,
  type StageHealth,
  type StageMessage,
  type StageScene,
  type StageTransport,
} from '~/lib/stage/stageLink'
import {
  motionDefaults,
  REEL_VIEWS,
  STAGE_REPLAYS,
  type MotionOptions,
} from '~/utils/replay/motionLayers'

/** `away`: paired, but one of the two lines is broken. It comes back by itself. */
type Status = 'idle' | 'connecting' | 'waiting' | 'paired' | 'away' | 'error'
interface Snapshot {
  cue: StageCue
  air: StageAir
  showing: string
  prepared: StageScene | null
  health: StageHealth | null
  transport: StageTransport | null
  motion: MotionOptions
}
interface Peer {
  snapshot: () => Snapshot
  follow: (value: Snapshot) => void
  receive: (message: StageMessage) => void
  setMotion: (motion: MotionOptions) => void
  leave: () => void
}

const commands = new Set(['control', 'prepare', 'cue', 'layers', 'ask'])
const reports = new Set(['alive', 'health', 'transport', 'ack', 'failed', 'bye'])
const errors: Record<string, string> = {
  INVALID_CODE: '號碼不對或已經用過，請看大螢幕上現在的號碼',
  EXPIRED: '已經過期，請再連一次',
  RATE_LIMITED: '嘗試次數過多，請稍後再試',
}

function validControl(control: StageControl | undefined) {
  if (!control) return false
  if (control.action === 'seek') return Number.isFinite(control.at) && control.at >= 0
  return ['toggle', 'restart', 'again', 'previous', 'next'].includes(control.action)
}

/** Only the supported controls are shared. Never forward arbitrary local storage fields. */
export function stageMotion(value: MotionOptions): MotionOptions {
  const opts = { ...motionDefaults }
  for (const key of Object.keys(opts) as (keyof MotionOptions)[]) {
    // The others are read one by one below.
    if (typeof opts[key] === 'boolean' && typeof value[key] === 'boolean')
      Object.assign(opts, { [key]: value[key] })
  }
  if (['video', 'follow', 'figure', 'split'].includes(value.view)) opts.view = value.view
  if (value.reel && REEL_VIEWS.includes(value.reel)) opts.reel = value.reel
  if (Array.isArray(value.replays))
    opts.replays = STAGE_REPLAYS.filter(replay => value.replays.includes(replay))
  if (Number.isFinite(value.angle)) opts.angle = Math.min(180, Math.max(-180, value.angle))
  if ([0.25, 0.4, 0.5, 1].includes(value.rate)) opts.rate = value.rate
  return opts
}

const CODE_LENGTH = 6
/** A code that nobody used is replaced by a new one, for as long as the window with it is open. */
const CODE_MS = 115_000
const RETRY_MS = [500, 1_000, 2_000, 4_000, 8_000]

/**
 * One phone and one big screen. The code is used once; after that both find each other again when a
 * line breaks, a phone was locked or a page was loaded again. A new line never inherits commands
 * that waited in the old one.
 */
export function useStageRemote(matchId: string, role: 'stage' | 'director', peer: Peer) {
  const status = ref<Status>('idle')
  const code = ref('')
  const error = ref('')
  const host = role === 'stage'
  let socket: WebSocket | null = null
  let timeout: ReturnType<typeof setTimeout> | undefined
  let pending: ReturnType<typeof setTimeout> | undefined
  let seekTimer: ReturnType<typeof setTimeout> | undefined
  let seekAt: number | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let tries = 0
  let key: string | null = null
  const keyName = `vollyai-remote:${role}:${matchId}`
  function remember(value: string | null) {
    key = value
    try {
      if (value) sessionStorage.setItem(keyName, value)
      else sessionStorage.removeItem(keyName)
    } catch {
      // Without storage a page that is loaded again has to be paired again.
    }
  }
  const active = () => socket !== null || key !== null

  /** What waited for its turn was meant for the pair as it was. */
  function forget() {
    clearTimeout(pending)
    pending = undefined
    clearTimeout(seekTimer)
    seekTimer = undefined
    seekAt = null
  }
  function drop() {
    clearTimeout(timeout)
    forget()
    const old = socket
    socket = null
    if (!old) return
    old.onopen = old.onmessage = old.onerror = old.onclose = null
    old.close()
  }
  /** For good. */
  function close(reason = '') {
    const was = active()
    clearTimeout(retry)
    drop()
    remember(null)
    code.value = ''
    error.value = reason
    status.value = reason ? 'error' : 'idle'
    if (was && !host) peer.leave()
  }
  /** The line broke. What is on air goes on, and the pair is joined again. */
  function lost() {
    if (!key) return close('連不上，請再試一次')
    drop()
    status.value = 'away'
    clearTimeout(retry)
    retry = setTimeout(resume, RETRY_MS[Math.min(tries, RETRY_MS.length - 1)])
    tries += 1
  }
  function resume() {
    clearTimeout(retry)
    if (key) connect({ type: 'resume', key, as: host ? 'stage' : 'director' })
  }
  /** A phone that is unlocked, or a line that is back, does not wait for the next try. */
  function wake() {
    if (key && status.value === 'away' && !document.hidden) {
      tries = 0
      resume()
    }
  }
  function write(message: unknown) {
    if (socket?.readyState === 1) socket.send(JSON.stringify(message))
  }
  function flushSeek() {
    clearTimeout(seekTimer)
    seekTimer = undefined
    if (seekAt !== null) write({ type: 'control', control: { action: 'seek', at: seekAt } })
    seekAt = null
  }
  function send(message: StageMessage) {
    if (status.value !== 'paired' || !(host ? reports : commands).has(message.type)) return
    // Scrubbing can yield more input events than the relay accepts per second.
    if (message.type === 'control' && message.control.action === 'seek') {
      if (!Number.isFinite(message.control.at)) return
      seekAt = Math.max(0, message.control.at)
      seekTimer ??= setTimeout(flushSeek, 60)
      return
    }
    if (message.type === 'cue' || message.type === 'control') flushSeek()
    write(message)
  }
  function snapshot() {
    if (host && status.value === 'paired') write({ type: 'snapshot', snapshot: peer.snapshot() })
  }
  /** Coalesce slider movement, always delivering the last value for this session. */
  function motion() {
    if (status.value !== 'paired' || pending !== undefined) return
    pending = setTimeout(() => {
      pending = undefined
      if (host) snapshot()
      else write({ type: 'motion', motion: peer.snapshot().motion })
    }, 100)
  }
  function connect(hello: Record<string, string>) {
    const again = hello.type === 'resume'
    drop()
    if (!again) {
      remember(null)
      error.value = ''
      status.value = 'connecting'
    }
    const url = new URL('/ws/stage', window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('matchId', matchId)
    let ws: WebSocket
    try {
      ws = new WebSocket(url.toString())
    } catch {
      return lost()
    }
    socket = ws
    let linked = false
    timeout = setTimeout(lost, 10_000)
    ws.onopen = () => write(hello)
    ws.onclose = lost
    ws.onerror = lost
    ws.onmessage = event => {
      if (ws !== socket || typeof event.data !== 'string') return
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (!message || typeof message.type !== 'string') return
      if (message.type === 'error')
        return close(
          Object.hasOwn(errors, message.code) ? errors[message.code] : '連不上，請再試一次',
        )
      if (message.type === 'away') {
        // The other one is gone for now; this line stays and says when it is back.
        clearTimeout(timeout)
        forget()
        linked = true
        status.value = 'away'
        return
      }
      if (
        message.type === 'code' &&
        host &&
        !linked &&
        typeof message.code === 'string' &&
        /^\d{6}$/.test(message.code)
      ) {
        clearTimeout(timeout)
        code.value = message.code
        status.value = 'waiting'
        timeout = setTimeout(() => connect({ type: 'host' }), CODE_MS)
        return
      }
      if (message.type === 'paired' && typeof message.key === 'string') {
        linked = true
        tries = 0
        remember(message.key)
        code.value = ''
        if (host) {
          clearTimeout(timeout)
          status.value = 'paired'
          snapshot()
        } else if (status.value !== 'away') status.value = 'waiting'
        return
      }
      if (!linked) return
      // The phone waits for the stage's cue. A local rehearsal is never a handshake.
      if (!host && message.type === 'snapshot') {
        const value = message.snapshot as Snapshot | undefined
        const cue = parseStageCue(value?.cue)
        const air = parseStageAir(value?.air)
        if (!value || !cue || !air || !value.motion || typeof value.showing !== 'string') return
        peer.follow({
          ...value,
          cue,
          air,
          prepared: parseStageScene(value.prepared),
          // A local slider gesture takes precedence over an unrelated stage refresh.
          motion: pending === undefined ? stageMotion(value.motion) : peer.snapshot().motion,
        })
        clearTimeout(timeout)
        status.value = 'paired'
        return
      }
      if (status.value !== 'paired') return
      if (host && message.type === 'motion' && message.motion)
        return peer.setMotion(stageMotion(message.motion))
      if (!(host ? commands : reports).has(message.type)) return
      if (message.type === 'control' && !validControl(message.control)) return
      if (message.type === 'prepare' && message.scene !== null && !parseStageScene(message.scene))
        return
      // The screen was closed or loaded again. It has some time to come back.
      if (message.type === 'bye') {
        forget()
        status.value = 'away'
        return
      }
      peer.receive(message)
    }
  }
  const remote = {
    status,
    code,
    error,
    host: () => {
      if (host) connect({ type: 'host' })
    },
    join: (input: string) => {
      const pin = input.replace(/\D/g, '')
      if (host) return
      if (pin.length === CODE_LENGTH) connect({ type: 'join', code: pin })
      else error.value = '請輸入大螢幕上的 6 位數號碼'
    },
    /** By a person: the other one is told, and nothing is joined again. */
    disconnect: () => {
      write({ type: 'end' })
      close()
    },
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('pageshow', wake)
    try {
      key = sessionStorage.getItem(keyName)
    } catch {
      key = null
    }
    if (!key) return
    status.value = 'away'
    resume()
  })
  onUnmounted(() => {
    clearTimeout(retry)
    document.removeEventListener('visibilitychange', wake)
    window.removeEventListener('online', wake)
    window.removeEventListener('pageshow', wake)
    drop()
  })
  return {
    remote,
    active,
    send,
    snapshot,
    motion,
    timeoutDesk: lost,
  }
}
