import { describe, expect, it } from 'vitest'
import { callLifetime, pendingCalls, stageCallLayout } from './stageCallLayout'
import type { RallyHit } from './stageRally'

describe('adjacent attack and block captions', () => {
  it('reserves space for larger verbs without expanding the player name', () => {
    const input = {
      at: { x: 924, y: 420 },
      players: [],
      path: [],
      blocked: [],
      wing: null,
      who: '55 Radan Salehi',
      number: '55',
    }
    const attack = stageCallLayout({ ...input, emphasis: 'featured', wing: 'left' })
    const block = stageCallLayout({
      ...input,
      emphasis: 'featured',
      wing: 'right',
      blocked: [attack.place!],
    })
    expect(attack).toMatchObject({ size: 58, who: '#55 Salehi' })
    expect(attack.place!.x + attack.place!.width).toBeLessThan(block.place!.x)
    expect(stageCallLayout({ ...input, emphasis: 'strong' })).toMatchObject({ size: 48 })
    expect(stageCallLayout(input)).toMatchObject({ size: 32 })
  })
  it('keeps the attack even when both contacts cross one presentation callback', () => {
    const hits = [
      { at: 0, label: '發球' },
      { at: 7.41, label: '殺球' },
      { at: 7.45, label: '攔網' },
    ] as RallyHit[]
    expect(pendingCalls(hits, 0, 3, 7.47).map(c => c.hit.label)).toEqual(['殺球', '攔網'])
    expect(pendingCalls(hits, 2, 3, 7.47).map(c => c.id)).toEqual([3])
    expect(pendingCalls(hits, 3, 3, 7.47)).toEqual([])
    expect(pendingCalls(hits, 0, 3, 8)).toEqual([])
  })
  it('holds opposite halves and shortens names when viewers need both contacts', () => {
    const common = {
      players: [{ x: 815, y: 480, width: 320, height: 400 }],
      path: [{ x: 912, y: 363 }],
      at: { x: 935, y: 430 },
      number: '8',
      who: '8 Wei Huang',
    }
    const a = stageCallLayout({ ...common, blocked: [], wing: 'left' })
    expect(a.place).toBeTruthy()
    const b = stageCallLayout({
      ...common,
      who: 'W'.repeat(60),
      blocked: [a.place!],
      wing: 'right',
    })
    expect(b.place).toBeTruthy()
    expect(b.who).toBe('#8')
    expect(a.place!.x + a.place!.width).toBeLessThan(960)
    expect(b.place!.x).toBeGreaterThan(960)
    expect(
      stageCallLayout({
        ...common,
        wing: null,
        blocked: [{ x: 0, y: 0, width: 1920, height: 1080 }],
      }).place,
    ).toBeNull()
  })
})

it('pairs short labels around the actual contact when the net is off centre', () => {
  const common = {
    who: '55 Radan Salehi',
    number: '55',
    divider: 765,
    players: [],
    path: [],
  }
  const attack = stageCallLayout({ ...common, at: { x: 730, y: 434 }, wing: 'left', blocked: [] })
  const block = stageCallLayout({
    ...common,
    at: { x: 800, y: 440 },
    number: '9',
    wing: 'right',
    blocked: [attack.place!],
  })
  expect(attack.who).toBe('#55 Salehi')
  expect(attack.place!.x + attack.place!.width).toBeLessThan(765)
  expect(block.place!.x).toBeGreaterThan(765)
  expect(block.place!.x).toBeLessThan(900)
  expect(attack.place!.width).toBeLessThan(260)
  expect(attack.place!.height).toBe(block.place!.height)
})

it('clears the set for a quick spike and block without cutting a slow-motion set short', () => {
  expect(callLifetime(950, 9.98, 10.5, 1)).toBeCloseTo(400, -1)
  expect(callLifetime(950, 9.98, 10.5, 0.25)).toBe(950)
  expect(callLifetime(1350, 10.5, undefined, 1)).toBe(1350)
})

it('places the speed in the same free space as its attack and keeps the block separate', () => {
  const common = {
    at: { x: 940, y: 420 },
    players: [],
    path: [],
    who: '55 Radan Salehi',
    number: '55',
    emphasis: 'featured' as const,
  }
  const attack = stageCallLayout({ ...common, kmh: 106, wing: 'left', blocked: [] })
  expect(attack).toMatchObject({ kmh: 106, who: '#55 Salehi', stacked: true })
  const block = stageCallLayout({ ...common, wing: 'right', blocked: [attack.place!] })
  expect(attack.place!.x + attack.place!.width).toBeLessThan(block.place!.x)
  expect(attack.place!.width).toBeGreaterThanOrEqual(166)
  expect(block).toMatchObject({ kmh: null })
})
