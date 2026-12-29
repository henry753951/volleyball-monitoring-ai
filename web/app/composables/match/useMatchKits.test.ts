import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { DEFAULT_COLORS, DEFAULT_CUE, stageChannelName } from '~/lib/stage/stageLink'
import {
  kitsBy,
  kitsOf,
  matchKits,
  noteMatchKits,
  readShirtsAgain,
  saveKits,
  useMatchKits,
} from './useMatchKits'

const choose = (home: string) =>
  localStorage.setItem(
    stageChannelName('m1'),
    JSON.stringify({ ...DEFAULT_CUE, colors: { ...DEFAULT_COLORS, home } }),
  )
const home = () => document.documentElement.style.getPropertyValue('--home')
afterEach(() => localStorage.clear())

it('shows the colours chosen at the desk, also when they change, and only for that match', () => {
  choose('#e5484d')
  const scope = effectScope()
  scope.run(() => useMatchKits('m1'))
  expect(home()).toBe('#e5484d')
  expect(matchKits.value.home).toBe('#e5484d')
  choose('#5b7cfa')
  window.dispatchEvent(new StorageEvent('storage', { key: stageChannelName('m1') }))
  expect(home()).toBe('#5b7cfa')
  scope.stop()
  expect(home()).toBe('')
  expect(matchKits.value).toEqual(DEFAULT_COLORS)
})

describe('colours that the server keeps', () => {
  const teams = [{ id: 't1' }, { id: 't2' }]
  const chosen = { home: '#111111', away: '#222222' }
  const kits = (by: 'person' | 'shirts', home: string) => ({
    by,
    colors: { t2: '#0000ff', t1: home },
  })
  const answer = (value: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(value))),
    )
  afterEach(() => vi.unstubAllGlobals())

  it('puts a person first, then the desk, then the shirts', () => {
    noteMatchKits({ id: 'k1', teams, kits: kits('shirts', '#00ff00') })
    expect(kitsOf('k1', DEFAULT_COLORS)).toEqual({ home: '#00ff00', away: '#0000ff' })
    expect(kitsOf('k1', chosen)).toBe(chosen)
    noteMatchKits({ id: 'k1', teams, kits: kits('person', '#ff0000') })
    expect(kitsOf('k1', chosen)).toEqual({ home: '#ff0000', away: '#0000ff' })
    noteMatchKits({ id: 'k1', teams, kits: null })
    expect(kitsOf('k1', DEFAULT_COLORS)).toEqual(DEFAULT_COLORS)
  })

  it('shows a change of another device without a reload', async () => {
    const scope = effectScope()
    scope.run(() => useMatchKits('k2'))
    expect(home()).toBe('')
    noteMatchKits({ id: 'k2', teams, kits: kits('person', '#ff0000') })
    await nextTick()
    expect(home()).toBe('#ff0000')
    scope.stop()
  })

  it('sends a choice with the teams it belongs to, and shows it at once', async () => {
    noteMatchKits({ id: 'k3', teams, kits: null })
    answer({ data: { setMatchKits: kits('person', '#111111') } })
    const saving = saveKits('k3', chosen)
    expect(kitsOf('k3', DEFAULT_COLORS)).toEqual(chosen)
    await saving
    const [, init] = vi.mocked(fetch).mock.calls[0]!
    expect(JSON.parse(String(init?.body)).variables).toEqual({
      matchId: 'k3',
      teamIds: ['t1', 't2'],
      colors: ['#111111', '#222222'],
      read: false,
    })
    // An answer from before the change does not bring the old colours back.
    noteMatchKits({ id: 'k3', teams, kits: null })
    expect(kitsBy('k3')).toBe('person')
  })

  it('takes a refused choice back', async () => {
    noteMatchKits({ id: 'k4', teams, kits: kits('shirts', '#00ff00') })
    answer({ errors: [{ message: 'Insufficient role' }] })
    await expect(saveKits('k4', chosen)).rejects.toThrow()
    expect(kitsOf('k4', DEFAULT_COLORS).home).toBe('#00ff00')
  })

  it('forgets every choice when the shirts are read again', async () => {
    localStorage.setItem(stageChannelName('k5'), JSON.stringify({ ...DEFAULT_CUE, colors: chosen }))
    noteMatchKits({ id: 'k5', teams, kits: kits('person', '#ff0000') })
    answer({ data: { setMatchKits: null } })
    await readShirtsAgain('k5')
    expect(kitsBy('k5')).toBeNull()
    expect(JSON.parse(localStorage.getItem(stageChannelName('k5'))!).colors).toEqual(DEFAULT_COLORS)
  })
})
