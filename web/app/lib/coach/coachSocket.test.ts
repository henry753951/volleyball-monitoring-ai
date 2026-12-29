import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCoachSocket } from './coachSocket'
import { createNetHealth } from '../app/netHealth'

class FakeSocket {
  static all: FakeSocket[] = []
  readyState = 0
  sent: string[] = []
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    FakeSocket.all.push(this)
  }
  send(text: string) {
    this.sent.push(text)
  }
  close() {
    this.closed = true
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  hear(value: unknown) {
    this.onmessage?.({ data: typeof value === 'string' ? value : JSON.stringify(value) })
  }
  pong() {
    this.hear({ ...JSON.parse(this.sent.at(-1)!), type: 'pong' })
  }
}

function setup() {
  const onState = vi.fn()
  const onMessage = vi.fn()
  const health = createNetHealth()
  const socket = createCoachSocket({
    url: () => 'ws://x',
    createSocket: () => new FakeSocket() as unknown as WebSocket,
    onState,
    onMessage,
    health,
  })
  return { socket, onState, onMessage, health }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  FakeSocket.all = []
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('createCoachSocket', () => {
  it('shares one connection and closes it with the last user', () => {
    const { socket } = setup()
    const first = socket.use()
    const second = socket.use()
    expect(FakeSocket.all).toHaveLength(1)
    first()
    first()
    expect(FakeSocket.all[0]!.closed).toBe(false)
    second()
    expect(FakeSocket.all[0]!.closed).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('leaves nothing open after going to the desk and back three times', () => {
    const { socket } = setup()
    let leave = socket.use()
    for (let turn = 0; turn < 6; turn += 1) {
      const next = socket.use()
      leave()
      leave = next
    }
    expect(FakeSocket.all.filter(item => !item.closed)).toHaveLength(1)
  })

  it('measures the delay and passes on announcements', () => {
    const { socket, onState, onMessage, health } = setup()
    socket.use()
    const line = FakeSocket.all[0]!
    line.open()
    line.pong()
    expect(onState).toHaveBeenLastCalledWith('online', expect.any(Number))
    expect(health.snapshot()).toMatchObject({ socket: 'open', rttMs: expect.any(Number) })
    line.hear('not json')
    line.hear({ type: 'match_state_invalidated', match_id: 'm' })
    expect(onMessage).toHaveBeenCalledTimes(1)
  })

  it('notices a line that went silent and does not wait for its close', () => {
    const { socket, onState } = setup()
    socket.use()
    const line = FakeSocket.all[0]!
    line.open()
    line.pong()
    vi.advanceTimersByTime(10_000)
    expect(onState).toHaveBeenLastCalledWith('online', expect.any(Number))
    vi.advanceTimersByTime(5_000)
    expect(onState).toHaveBeenLastCalledWith('offline', null)
    expect(line.closed).toBe(true)
    vi.advanceTimersByTime(1_000)
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('stays connected while pongs come', () => {
    const { socket } = setup()
    socket.use()
    FakeSocket.all[0]!.open()
    for (let turn = 0; turn < 20; turn += 1) {
      FakeSocket.all[0]!.pong()
      vi.advanceTimersByTime(5_000)
    }
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('waits longer after each refused connection, and reconnects when the line is back', () => {
    const { socket, health } = setup()
    socket.use()
    const times: number[] = []
    for (let turn = 0; turn < 5; turn += 1) {
      const before = FakeSocket.all.length
      FakeSocket.all.at(-1)!.onclose?.({ code: 1006 })
      let waited = 0
      while (FakeSocket.all.length === before) {
        vi.advanceTimersByTime(500)
        waited += 500
      }
      times.push(waited)
    }
    expect(times).toEqual([1_000, 2_000, 4_000, 8_000, 15_000])
    FakeSocket.all.at(-1)!.onclose?.({ code: 1006 })
    const before = FakeSocket.all.length
    health.noteOnline(false)
    health.noteOnline(true)
    expect(FakeSocket.all).toHaveLength(before + 1)
  })

  it('does not hammer a server that refuses the session', () => {
    const { socket } = setup()
    socket.use()
    FakeSocket.all[0]!.open()
    FakeSocket.all[0]!.onclose?.({ code: 1008 })
    vi.advanceTimersByTime(14_000)
    expect(FakeSocket.all).toHaveLength(1)
  })
})
