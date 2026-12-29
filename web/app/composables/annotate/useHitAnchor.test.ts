import { effectScope, shallowRef } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useHitAnchor } from './useHitAnchor'
import type { HitWindowTarget } from './useHitEditor'

beforeEach(() => vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance'] }))
afterEach(() => vi.useRealTimers())

it('follows its dot, glides to the next one, and gives up when the dot has left the view', () => {
  const target = shallowRef<HitWindowTarget | null>(null)
  let dots: Record<string, { x: number; y: number }> = {
    a: { x: 100, y: 5 },
    b: { x: 300, y: 5 },
  }
  const onGone = vi.fn()
  const scope = effectScope()
  const anchor = scope.run(() =>
    useHitAnchor({ target, placeOfHit: id => dots[id] ?? null, onGone }),
  )!
  target.value = { about: 'hit', hitId: 'a', x: 0, y: 0 }
  expect(anchor.getBoundingClientRect().x).toBe(100)
  target.value = { about: 'hit', hitId: 'b', x: 0, y: 0 }
  expect(anchor.getBoundingClientRect().x).toBe(100)
  vi.advanceTimersByTime(90)
  expect(anchor.getBoundingClientRect().x).toBeGreaterThan(200)
  vi.advanceTimersByTime(200)
  expect(anchor.getBoundingClientRect().x).toBe(300)
  expect(onGone).not.toHaveBeenCalled()
  dots = {}
  vi.advanceTimersByTime(100)
  expect(onGone).not.toHaveBeenCalled()
  expect(anchor.getBoundingClientRect().x).toBe(300)
  vi.advanceTimersByTime(300)
  expect(onGone).toHaveBeenCalled()
  scope.stop()
})
