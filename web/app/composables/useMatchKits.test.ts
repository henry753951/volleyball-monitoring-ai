import { afterEach, expect, it } from 'vitest'
import { effectScope } from 'vue'
import { DEFAULT_COLORS, DEFAULT_CUE, stageChannelName } from '~/lib/stageLink'
import { matchKits, useMatchKits } from './useMatchKits'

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
