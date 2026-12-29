import { othersOf } from '~/utils/stage/stageDistribution'
import { mount } from '@vue/test-utils'
import { isStageSetting } from '@volleyball-monitoring/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import { DEFAULT_CUE, NO_TRANSPORT, stageChannelName } from '~/lib/stage/stageLink'
import { motionDefaults } from '~/utils/replay/motionLayers'
import { useAiLayers } from '../director/useAiLayers'
import { useMotionSettings } from '../replay/useMotionSettings'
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

const KEY = 'k'.repeat(32)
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
    sessionStorage.clear()
    Socket.all = []
  })
  afterEach(() => {
    unmount()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('drops a seek that waited when the other side is gone', () => {
    const { link, remote } = open('director')
    remote.join('123456')
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'paired', key: KEY })
    ws.receive({ type: 'snapshot', snapshot })
    link.control({ action: 'seek', at: 4 })
    ws.receive({ type: 'away' })
    ws.receive({ type: 'paired', key: KEY })
    ws.receive({ type: 'snapshot', snapshot })
    vi.advanceTimersByTime(500)
    expect(ws.sent).not.toContainEqual(expect.objectContaining({ type: 'control' }))
    expect(remote.status.value).toBe('paired')
  })

  it('previews and takes the same distribution remotely without forwarding unexpected fields', () => {
    const { link, remote } = open('director')
    remote.join('123456')
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'paired', key: KEY })
    ws.receive({ type: 'snapshot', snapshot })
    const scene = {
      kind: 'distribution',
      home: {
        team: 'a',
        total: 4,
        known: 3,
        manual: 2,
        others: othersOf([]),
        first: { setter: 'p1', target: 'p2', choices: 3, count: 3, manual: 2, won: 1, along: 0.2 },
        second: null,
        third: null,
        fourth: null,
        fifth: null,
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
    remote.join('123 456')
    const ws = Socket.all[0]!
    expect(new URL(ws.url).search).toBe('?matchId=' + match)
    ws.onopen?.()
    ws.receive({ type: 'paired', key: KEY })
    expect(remote.status.value).toBe('waiting')
    link.send({ ...DEFAULT_CUE, sceneId: 'pre-pair' })
    link.control({ action: 'toggle' })
    Channel.local.receive({ type: 'hello' })
    ws.receive({ type: 'snapshot', snapshot })
    await vi.advanceTimersByTimeAsync(1100)
    expect(ws.sent).toEqual([{ type: 'join', code: '123456' }])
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
    ws.receive({ type: 'code', code: '123456' })
    expect(remote.code.value).toBe('123456')
    expect(remote.status.value).toBe('waiting')
    ws.receive({ type: 'control', control: { action: 'toggle' } })
    ws.receive({ type: 'paired', key: KEY })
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
    remote.join('123456')
    const socket = Socket.all[0]!
    socket.onopen?.()
    socket.receive({ type: 'paired', key: KEY })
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
    expect(socket.sent.slice(2)).toEqual([{ type: 'end' }])
  })

  it('holds back every cue while a screen is silent and joins it again by itself', async () => {
    const { link, remote } = open('director')
    remote.join('123456')
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'paired', key: KEY })
    ws.receive({ type: 'snapshot', snapshot })
    expect(link.connected.value).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(remote.status.value).toBe('away')
    expect(ws.readyState).toBe(3)
    link.send({ ...DEFAULT_CUE, sceneId: 'rehearsal' })
    expect(ws.sent).toEqual([{ type: 'join', code: '123456' }])
    await vi.advanceTimersByTimeAsync(1200)
    const again = Socket.all[1]!
    again.onopen?.()
    expect(again.sent).toEqual([{ type: 'resume', key: KEY, as: 'director' }])
    again.receive({ type: 'paired', key: KEY })
    expect(remote.status.value).toBe('away')
    again.receive({ type: 'snapshot', snapshot })
    expect(remote.status.value).toBe('paired')
    link.control({ action: 'next' })
    expect(again.sent.at(-1)).toEqual({ type: 'control', control: { action: 'next' } })
  })

  it('waits for a screen that is loaded again, and survives a reload of its own page', async () => {
    const first = open('director')
    first.remote.join('123456')
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'paired', key: KEY })
    ws.receive({ type: 'snapshot', snapshot })
    ws.receive({ type: 'bye' })
    expect(first.remote.status.value).toBe('away')
    ws.receive({ type: 'paired', key: KEY })
    ws.receive({ type: 'snapshot', snapshot })
    expect(first.remote.status.value).toBe('paired')
    unmount()
    const { remote } = open('director')
    expect(remote.status.value).toBe('away')
    Socket.all[1]!.onopen?.()
    expect(Socket.all[1]!.sent).toEqual([{ type: 'resume', key: KEY, as: 'director' }])
    // The other one ended it, or the server has forgotten the pair.
    Socket.all[1]!.receive({ type: 'error', code: 'EXPIRED' })
    expect(remote.status.value).toBe('error')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(Socket.all).toHaveLength(2)
  })

  it('tells the other one when a person ends it', () => {
    const { remote } = open('director')
    remote.join('123456')
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'paired', key: KEY })
    ws.receive({ type: 'snapshot', snapshot })
    remote.disconnect()
    expect(ws.sent.at(-1)).toEqual({ type: 'end' })
    expect(remote.status.value).toBe('idle')
    expect(sessionStorage).toHaveLength(0)
  })

  it('shows a new code when nobody used the old one', async () => {
    const { remote } = open('stage')
    remote.host()
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'code', code: '123456' })
    await vi.advanceTimersByTimeAsync(116_000)
    expect(ws.readyState).toBe(3)
    const next = Socket.all[1]!
    next.onopen?.()
    expect(next.sent).toEqual([{ type: 'host' }])
    ws.receive({ type: 'paired', key: KEY })
    expect(remote.status.value).toBe('connecting')
    next.receive({ type: 'code', code: '654321' })
    expect(remote.code.value).toBe('654321')
  })

  it('has nothing in what a screen tells that the server would refuse', () => {
    const { remote } = open('stage')
    remote.host()
    const ws = Socket.all[0]!
    ws.onopen?.()
    ws.receive({ type: 'code', code: '123456' })
    ws.receive({ type: 'paired', key: KEY })
    const told = ws.sent.at(-1) as { type: string; snapshot: unknown }
    expect(told.type).toBe('snapshot')
    expect(isStageSetting(told.snapshot)).toBe(true)
    expect(isStageSetting({ cue: { image: 'data:image/png;base64,abc' } })).toBe(false)
    expect(isStageSetting({ frames: [1] })).toBe(false)
  })

  it('handles invalid codes and a missing snapshot without leaking a command', async () => {
    const { link, remote } = open('director')
    remote.join('bad')
    expect(remote.error.value).toContain('6')
    expect(Socket.all).toHaveLength(0)
    remote.join('111111')
    Socket.all[0]!.receive({ type: 'error', code: 'INVALID_CODE' })
    expect(remote.error.value).toContain('號碼')
    remote.join('222222')
    const socket = Socket.all[1]!
    socket.onopen?.()
    socket.receive({ type: 'paired', key: KEY })
    socket.receive({ type: 'snapshot', snapshot: {} })
    socket.receive({ type: 'hello' })
    link.control({ action: 'toggle' })
    await vi.advanceTimersByTimeAsync(10100)
    expect(remote.status.value).toBe('away')
    expect(socket.sent).toHaveLength(1)
  })
})
