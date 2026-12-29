import { describe, expect, it } from 'vitest'
import type { StageHealth } from '~/lib/stage/stageLink'
import {
  UNKNOWN,
  currentHealth,
  deskStatus,
  nextClip,
  showAge,
  showMbps,
  showDurationSeconds,
  type DeskFacts,
} from './directorStatus'

const health: StageHealth = {
  fps: 60,
  late: 0,
  dropped: 0,
  bufferS: 3.8,
  bitrateKbps: 5_000,
  downKbps: 12_000,
  liveDelayS: 4.1,
  clipState: 'loading',
  clipProgress: 0.64,
  clipWaiting: false,
  level: 0,
  sceneId: 's',
  size: { width: 1920, height: 1080 },
  hidden: false,
  fullscreen: true,
  at: 10_000,
}
const rally = { kind: 'rally', rallyId: 'r1' } as const
const chosen = {
  scene: rally,
  pickedAt: 9_000,
  connected: true,
  air: { kind: 'live' } as const,
  health,
  failed: null,
  stored: null,
}
const facts: DeskFacts = {
  connected: true,
  unanswered: false,
  health,
  net: { online: true, level: 'good', rttMs: 38, downKbps: 12_000, dataAgeMs: 2_000 },
  read: 'ok',
  clip: { state: 'ready', progress: 1 },
  jobs: [],
}
const item = (id: string, change: Partial<DeskFacts> = {}) =>
  deskStatus({ ...facts, ...change }).find(entry => entry.id === id)!

describe('director status', () => {
  it('shows a dash for what was not measured, never a zero', () => {
    expect([showDurationSeconds(null), showMbps(null), showAge(null)]).toEqual([
      UNKNOWN,
      UNKNOWN,
      UNKNOWN,
    ])
    expect(showMbps(0)).toBe('0.0 Mbps')
  })
  it('drops the figures of a big screen that stopped reporting', () => {
    expect(currentHealth(health, 11_000)).toBe(health)
    expect(currentHealth(health, 15_000)).toBeNull()
  })
  it('says how far the chosen clip is', () => {
    expect(nextClip(chosen)).toEqual({ state: 'loading', progress: 0.64 })
    expect(nextClip({ ...chosen, failed: rally }).state).toBe('failed')
    expect(nextClip({ ...chosen, air: rally }).state).toBe('none')
    expect(nextClip({ ...chosen, scene: { kind: 'card' } }).state).toBe('none')
  })
  it('does not take a report about the clip before for the new one', () => {
    const before = { ...health, clipState: 'ready' as const }
    expect(nextClip({ ...chosen, health: before, pickedAt: 10_500 }).state).toBe('checking')
  })
  it('uses the clip on this device while there is no big screen', () => {
    const stored = { state: 'ready', progress: 1 }
    expect(nextClip({ ...chosen, connected: false, health: null, stored }).state).toBe('ready')
  })
  it('says in a few words that all is well', () => {
    expect(deskStatus(facts).map(entry => entry.text)).toEqual([
      '順暢',
      '延遲 4.1 秒',
      '良好',
      '已載好',
    ])
    expect(deskStatus(facts).some(entry => entry.warn)).toBe(false)
  })
  it('leaves out what has nothing to say, and never shows a lone dash', () => {
    const quiet = { ...facts, clip: { state: 'none', progress: 0 } as const }
    const line = deskStatus({ ...quiet, health: { ...health, liveDelayS: null } })
    expect(line.map(entry => entry.id)).toEqual(['stage', 'net'])
    expect(deskStatus({ ...quiet, health: null }).some(entry => entry.text === UNKNOWN)).toBe(false)
  })
  it('warns only about what the operator has to know', () => {
    expect(item('stage', { unanswered: true })).toMatchObject({ text: '沒有回應', warn: true })
    expect(item('stage', { health: { ...health, hidden: true, fps: null } }).warn).toBe(true)
    expect(item('live', { health: { ...health, bufferS: 0.4 } }).text).toBe('緩衝只剩 0.4 秒')
    // A clip that is nearly over has little left to load.
    expect(item('live', { health: { ...health, liveDelayS: null, bufferS: 0.4 } })).toBeUndefined()
    expect(item('stage', { health: { ...health, fps: 30 } })).toMatchObject({
      text: '不順',
      warn: true,
    })
    expect(item('stage', { health: { ...health, dropped: 60 } }).warn).toBe(true)
    expect(item('net', { net: { ...facts.net, level: 'offline', dataAgeMs: 65_000 } }).text).toBe(
      '沒有連線 · 1 分鐘前的資料',
    )
    expect(item('net', { read: 'ended' })).toMatchObject({ text: '登入已過期', warn: true })
  })
})
