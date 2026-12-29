// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, shallowRef } from 'vue'
import { motionDefaults } from '~/utils/replay/motionLayers'
import type { Look } from '~/utils/director/scenarios'
import { DEFAULT_REPLAY_LAYERS } from '../replay/useReplayLayers'
import { useLook } from './useLook'

let unmount: () => void = () => undefined
function open(draft: boolean, motion = {}) {
  const live = shallowRef<Look>({
    layers: { ...DEFAULT_REPLAY_LAYERS },
    motion: { ...motionDefaults, ...motion },
  })
  let state!: ReturnType<typeof useLook>
  const view = mount(
    defineComponent({
      setup() {
        state = useLook({
          scope: 'stage',
          draft,
          read: () => live.value,
          write: value => (live.value = value),
        })
        return () => null
      },
    }),
  )
  unmount = () => view.unmount()
  return { live, state }
}
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})
afterEach(() => {
  unmount()
  vi.useRealTimers()
})

describe('useLook', () => {
  it('tries a scenario out, says what changed for a moment, and goes back', () => {
    const { live, state } = open(true)
    const before = live.value
    state.pick('轉播')
    state.pick('教練')
    expect(live.value).toBe(before)
    expect(state.active.value).toEqual({ name: '教練', adapted: false })
    expect(state.changed.value.map(change => change.label)).toContain('骨架')
    vi.advanceTimersByTime(3_000)
    expect(state.changed.value).toEqual([])
    state.undo()
    expect(state.active.value.name).toBe('轉播')
    expect(state.look.value.motion.skeleton).toBe(false)
    state.undo()
    expect(state.pending.value).toBe(false)
    expect(state.canUndo.value).toBe(false)
  })
  it('keeps the name of the scenario when a detail is changed by hand', () => {
    const { state } = open(true)
    state.pick('轉播')
    const motion = { ...state.look.value.motion, skeleton: true, projection: true }
    state.edit({ ...state.look.value, motion })
    expect(state.active.value).toEqual({ name: '轉播', adapted: true })
    state.pick('轉播')
    expect(state.active.value).toEqual({ name: '轉播', adapted: false })
    expect(state.look.value.motion.skeleton).toBe(false)
  })
  it('works at once without a draft, and can still go back after it was applied', () => {
    const { live, state } = open(false)
    state.pick('技術')
    expect(live.value.motion.everyone).toBe(true)
    state.undo()
    expect(live.value.motion.everyone).toBe(false)
    unmount()
    const desk = open(true)
    desk.state.pick('技術')
    desk.state.apply()
    expect(desk.live.value.motion.everyone).toBe(true)
    desk.state.undo()
    expect(desk.state.pending.value).toBe(true)
    expect(desk.live.value.motion.everyone).toBe(true)
  })
  it('saves its own scenario and finds it again', async () => {
    const { state } = open(false)
    expect(state.own.value).toBeNull()
    state.pick('教練')
    state.edit({ ...state.look.value, layers: { ...state.look.value.layers, lines: true } })
    state.saveOwn()
    expect(state.active.value).toEqual({ name: '我的', adapted: false })
    state.pick('轉播')
    await nextTick()
    unmount()
    const again = open(false).state
    again.pick('我的')
    expect(again.look.value.layers.lines).toBe(true)
    expect(again.look.value.motion.skeleton).toBe(true)
  })
  it('takes one pull on a slider back in one step', () => {
    const { state } = open(true)
    for (const angle of [10, 20, 30])
      state.edit({ ...state.look.value, motion: { ...state.look.value.motion, angle } }, 'angle')
    expect(state.look.value.motion.angle).toBe(30)
    state.undo()
    expect(state.look.value.motion.angle).toBe(0)
  })
})
