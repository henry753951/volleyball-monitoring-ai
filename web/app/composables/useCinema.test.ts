// @vitest-environment jsdom
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCinema } from './useCinema'

afterEach(() => vi.useRealTimers())

describe('the film alone on a phone', () => {
  it('hides the controls while it plays and brings them back with a tap', async () => {
    vi.useFakeTimers()
    const playing = ref(false)
    const toggle = vi.fn(() => (playing.value = !playing.value))
    const film = effectScope().run(() => useCinema(() => playing.value, toggle))!
    film.spread.value = true
    expect(film.quiet.value).toBe(false)
    film.tap()
    await nextTick()
    expect(playing.value).toBe(true)
    vi.advanceTimersByTime(3_100)
    expect(film.quiet.value).toBe(true)
    film.tap()
    expect(film.quiet.value).toBe(false)
    expect(playing.value).toBe(true)
    film.tap()
    expect(playing.value).toBe(false)
  })
  it('stays out of the way of an ordinary page', () => {
    const toggle = vi.fn()
    const film = effectScope().run(() => useCinema(() => true, toggle))!
    expect(film.quiet.value).toBe(false)
    film.tap()
    expect(toggle).toHaveBeenCalledOnce()
  })
})
