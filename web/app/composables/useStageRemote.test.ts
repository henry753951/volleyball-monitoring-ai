import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import { DEFAULT_CUE, NO_TRANSPORT, stageChannelName } from '~/lib/stageLink'
import { motionDefaults } from '~/utils/motionLayers'
import { useAiLayers } from './useAiLayers'
import { useMotionSettings } from './useMotionSettings'
import { useStageLink } from './useStageLink'

class Socket {
  static all: Socket[] = []
  readyState = 1
  onopen: (() => void) | null = null
  onmessage: ((event: MessageEvent<string>) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  sent: unknown[] = []
  constructor(readonly url: string) {
    Socket.all.push(this)
  }
  close() {
    this.readyState = 3
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  receive(data: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(data) }))
  }
}

class Channel extends EventTarget {
  static local: Channel
  postMessage = vi.fn()
  close = vi.fn()
  constructor() {
    super()
    Channel.local = this
  }
  receive(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
}

const match = '34248a8d-c405-4979-a5da-62b1d1e115fc'
const saved = {
  ...DEFAULT_CUE,
  id: 'old',
  sceneId: 'old',
  scene: { kind: 'rally', rallyId: 'old' },
}
const cue = {
  ...DEFAULT_CUE,
  id: 'desk',
  sceneId: 'a',
  scene: { kind: 'rally', rallyId: 'r1' },
  layers: { ...DEFAULT_CUE.layers, boxes: true },
}
const snapshot = {
  cue,
  air: { sceneId: 'a', scene: { kind: 'live' }, at: 123, done: cue.scene },
  showing: '比賽',
  prepared: { kind: 'teams' },
  health: null,
  transport: { ...NO_TRANSPORT, kind: 'live' },
  motion: { ...motionDefaults, view: 'figure', angle: 25 },
}

let unmount: () => void
function open(role: 'director' | 'stage') {
  let link!: ReturnType<typeof useStageLink>
  let motion!: ReturnType<typeof useMotionSettings>
  let ai!: ReturnType<typeof useAiLayers>
  const wrapper = mount(
    defineComponent({
      setup() {
        link = useStageLink(match, role)
        motion = useMotionSettings('stage')
        ai = useAiLayers()
        return () => null
      },
    }),
  )
  unmount = () => wrapper.unmount()
  return { link, ai, motion, remote: link.remote }
}

describe('stage pairing', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', Socket)
    vi.stubGlobal('BroadcastChannel', Channel)
    localStorage.clear()
    Socket.all = []
  })
  afterEach(() => {
    unmount()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('previews and takes the same distribution remotely without forwarding unexpected fields', () => {
    const { link, remote } = open('director')
    remote.join('12345678')
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'paired' })
    ws.receive({ type: 'snapshot', snapshot })
    const scene = {
      kind: 'distribution',
      home: {
        team: 'a',
        total: 4,
        known: 3,
        manual: 2,
        first: { setter: 'p1', target: 'p2', choices: 3, count: 3, manual: 2 },
        second: null,
        third: null,
        fourth: null,
      },
      away: null,
    } as const
    link.prepare(scene)
    link.send({ ...DEFAULT_CUE, scene, sceneId: 'ok' })
    expect(ws.sent.at(-2)).toEqual({ type: 'prepare', scene })
    expect(ws.sent.at(-1)).toMatchObject({ type: 'cue', cue: { scene, sceneId: 'ok' } })
    const before = ws.sent.length
    const invalid = { ...scene, notes: 'private' }
    link.prepare(invalid)
    link.send({ ...DEFAULT_CUE, scene: invalid, sceneId: 'invalid' })
    expect(ws.sent).toHaveLength(before)
    expect(link.cue.value.scene).toEqual(scene)
  })
  it('takes the stage snapshot first without replaying the local rehearsal or echoing its settings', async () => {
    localStorage.setItem(stageChannelName(match), JSON.stringify(saved))
    const { link, remote, ai, motion } = open('director')
    expect(Socket.all).toHaveLength(0)
    remote.join('1234 5678')
    const ws = Socket.all[0]!
    expect(new URL(ws.url).search).toBe('?matchId=' + match)
    ws.onopen?.()
    ws.receive({ type: 'paired' })
    expect(remote.status.value).toBe('waiting')
    link.send({ ...DEFAULT_CUE, sceneId: 'pre-pair' })
    link.control({ action: 'toggle' })
    Channel.local.receive({ type: 'hello' })
    ws.receive({ type: 'snapshot', snapshot })
    await vi.advanceTimersByTimeAsync(1100)
    expect(ws.sent).toEqual([{ type: 'join', code: '12345678' }])
    expect(remote.status.value).toBe('paired')
    expect(link.connected.value).toBe(true)
    expect(link.air.value).toEqual(snapshot.air)
    expect(link.cue.value.scene).toEqual(cue.scene)
    expect(link.prepared.value).toEqual(snapshot.prepared)
    expect(link.transport.value).toEqual(snapshot.transport)
    expect(motion.value.view).toBe('figure')
    expect(ai.layers.value.boxes).toBe(true)
    Channel.local.postMessage.mockClear()
    link.control({ action: 'next' })
    ai.apply({ ...ai.layers.value, boxes: false })
    motion.value.angle = 37
    await nextTick()
    motion.value.angle = 49
    await vi.advanceTimersByTimeAsync(120)
    expect(ws.sent.slice(1)).toEqual([
      { type: 'control', control: { action: 'next' } },
      { type: 'layers', layers: { ...cue.layers, boxes: false } },
      { type: 'motion', motion: { ...snapshot.motion, angle: 49 } },
    ])
    expect(Channel.local.postMessage).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(stageChannelName(match))!).id).toBe('old')
    remote.disconnect()
    expect(link.connected.value).toBe(false)
    expect(link.cue.value.id).toBe('old')
    expect(ws.readyState).toBe(3)
  })

  it('sends a stage snapshot and current transport, keeping video and local watch requests off the socket', async () => {
    const { link, remote, motion } = open('stage')
    const control = vi.fn()
    link.onControl(control)
    remote.host()
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'code', code: '12345678' })
    expect(remote.code.value).toBe('12345678')
    expect(remote.status.value).toBe('waiting')
    ws.receive({ type: 'control', control: { action: 'toggle' } })
    ws.receive({ type: 'paired' })
    expect(remote.code.value).toBe('')
    expect(ws.sent).toEqual([
      { type: 'host' },
      { type: 'snapshot', snapshot: expect.objectContaining({ cue: DEFAULT_CUE }) },
    ])
    ws.receive({ type: 'control', control: { action: 'seek', at: -1 } })
    ws.receive({ type: 'control', control: { action: 'toggle' } })
    expect(control).toHaveBeenCalledExactlyOnceWith({ action: 'toggle' })
    ws.receive({ type: 'cue', cue })
    ws.receive({ type: 'layers', layers: { ...cue.layers, on: false } })
    ws.receive({ type: 'motion', motion: snapshot.motion })
    await vi.advanceTimersByTimeAsync(150)
    expect(link.cue.value.scene).toEqual(cue.scene)
    expect(link.layers.value.on).toBe(false)
    expect(motion.value).toEqual(snapshot.motion)
    expect(JSON.parse(localStorage.getItem(stageChannelName(match))!).layers.on).toBe(false)
    expect(ws.sent.at(-1)).toMatchObject({ type: 'ack', id: cue.id })
    link.reportTransport(NO_TRANSPORT)
    link.sendPicture({ jpeg: new ArrayBuffer(4), rallyId: null, live: true, decided: false })
    ws.receive({ type: 'watch' })
    expect(link.watched()).toBe(false)
    expect(ws.sent.at(-1)).toEqual({ type: 'transport', transport: NO_TRANSPORT })
    expect(Channel.local.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'picture' }),
    )
    Channel.local.receive({ type: 'cue', cue: DEFAULT_CUE })
    expect(ws.sent.at(-1)).toMatchObject({ type: 'snapshot', snapshot: { cue: DEFAULT_CUE } })
  })

  it('coalesces scrubbing and drops pending changes on disconnect', async () => {
    const { remote, link, motion } = open('director')
    remote.join('12345678')
    const socket = Socket.all[0]!
    socket.onopen?.()
    socket.receive({ type: 'paired' })
    socket.receive({ type: 'snapshot', snapshot })
    for (let at = 0; at < 100; at++) link.control({ action: 'seek', at })
    await vi.advanceTimersByTimeAsync(70)
    expect(socket.sent).toHaveLength(2)
    expect(socket.sent[1]).toEqual({ type: 'control', control: { action: 'seek', at: 99 } })
    link.control({ action: 'seek', at: 100 })
    motion.value.angle = 77
    await nextTick()
    remote.disconnect()
    await vi.advanceTimersByTimeAsync(150)
    expect(socket.sent).toHaveLength(2)
  })

  it('disconnects a silent screen before local rehearsal can send further cues to it', async () => {
    const { link, remote } = open('director')
    remote.join('12345678')
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'paired' })
    ws.receive({ type: 'snapshot', snapshot })
    expect(link.connected.value).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(link.connected.value).toBe(false)
    expect(remote.status.value).toBe('error')
    expect(ws.readyState).toBe(3)
    link.send({ ...DEFAULT_CUE, sceneId: 'rehearsal' })
    expect(ws.sent).toEqual([{ type: 'join', code: '12345678' }])
  })

  it('expires the host code, ignores the old socket and never reconnects by itself', async () => {
    const { remote } = open('stage')
    remote.host()
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'code', code: '12345678' })
    await vi.advanceTimersByTimeAsync(121000)
    expect(remote.status.value).toBe('error')
    expect(remote.code.value).toBe('')
    expect(ws.readyState).toBe(3)
    expect(Socket.all).toHaveLength(1)
    remote.host()
    ws.receive({ type: 'paired' })
    expect(remote.status.value).toBe('connecting')
    window.dispatchEvent(new Event('pagehide'))
    expect(Socket.all[1]!.readyState).toBe(3)
  })

  it('handles invalid codes and a missing snapshot without leaking a command', async () => {
    const { link, remote } = open('director')
    remote.join('bad')
    expect(remote.error.value).toContain('8')
    expect(Socket.all).toHaveLength(0)
    remote.join('11111111')
    Socket.all[0]!.receive({ type: 'error', code: 'INVALID_CODE' })
    expect(remote.error.value).toContain('配對碼')
    remote.join('22222222')
    const socket = Socket.all[1]!
    socket.onopen?.()
    socket.receive({ type: 'paired' })
    socket.receive({ type: 'snapshot', snapshot: {} })
    socket.receive({ type: 'hello' })
    link.control({ action: 'toggle' })
    await vi.advanceTimersByTimeAsync(10100)
    expect(remote.status.value).toBe('error')
    expect(socket.sent).toHaveLength(1)
  })
})
