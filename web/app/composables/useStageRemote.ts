import { onUnmounted, ref } from 'vue'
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
} from '~/lib/stageLink'
import { motionDefaults, type MotionOptions } from '~/utils/motionLayers'

type Status = 'idle' | 'connecting' | 'waiting' | 'paired' | 'error'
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
  INVALID_CODE: '配對碼有誤或已失效，請確認使用相同帳號和場次',
  EXPIRED: '配對碼已過期，請重新取得',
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
    if (key === 'reprise' || key === 'view' || key === 'angle' || key === 'rate') continue
    if (typeof value[key] === 'boolean') opts[key] = value[key]
  }
  if (['video', 'follow', 'figure', 'split'].includes(value.view)) opts.view = value.view
  if (Number.isFinite(value.angle)) opts.angle = Math.min(180, Math.max(-180, value.angle))
  if ([0.25, 0.4, 0.5, 1].includes(value.rate)) opts.rate = value.rate
  return opts
}

/** Explicit, one-use pairing. A new socket never inherits pending commands from the old one. */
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
  const active = () => socket !== null

  function close(reason = '') {
    clearTimeout(timeout)
    clearTimeout(pending)
    pending = undefined
    clearTimeout(seekTimer)
    seekTimer = undefined
    seekAt = null
    const old = socket
    socket = null
    code.value = ''
    error.value = reason
    status.value = reason ? 'error' : 'idle'
    if (!old) return
    old.onopen = old.onmessage = old.onerror = old.onclose = null
    old.close()
    if (!host) peer.leave()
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
  function connect(input = '') {
    close()
    const pin = input.replace(/[\s-]/g, '')
    if (!host && !/^\d{8}$/.test(pin)) return close('請輸入 8 位數配對碼')
    status.value = 'connecting'
    const url = new URL('/ws/stage', window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('matchId', matchId)
    let ws: WebSocket
    try {
      ws = new WebSocket(url.toString())
    } catch {
      return close('無法連線至遙控服務')
    }
    socket = ws
    let linked = false
    timeout = setTimeout(() => close('連線逾時，請重新配對'), 10000)
    ws.onopen = () => write(host ? { type: 'host' } : { type: 'join', code: pin })
    ws.onclose = () => close('遙控已中斷，請重新配對')
    ws.onerror = () => close('無法連線，請確認已登入')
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
          Object.hasOwn(errors, message.code) ? errors[message.code] : '無法配對，請重試',
        )
      if (
        message.type === 'code' &&
        host &&
        !linked &&
        typeof message.code === 'string' &&
        /^\d{8}$/.test(message.code)
      ) {
        clearTimeout(timeout)
        code.value = message.code
        status.value = 'waiting'
        timeout = setTimeout(() => close(errors.EXPIRED), 120000)
        return
      }
      if (message.type === 'paired' && !linked) {
        linked = true
        code.value = ''
        if (host) {
          clearTimeout(timeout)
          status.value = 'paired'
          snapshot()
        } else status.value = 'waiting'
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
      if (message.type === 'bye') return close()
      peer.receive(message)
    }
  }
  const remote = {
    status,
    code,
    error,
    host: () => {
      if (host) connect()
    },
    join: (pin: string) => {
      if (!host) connect(pin)
    },
    disconnect: () => close(),
  }
  onUnmounted(remote.disconnect)
  return {
    remote,
    active,
    send,
    snapshot,
    motion,
    timeoutDesk: () => close('連線逾時，請重新配對'),
  }
}
