import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onBeforeUnmount, ref } from 'vue'
import { POINT_RESULT_MS } from '~/utils/pointPlay'
import StagePointResult from './StagePointResult.vue'

let busy: () => boolean
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
  vi.stubGlobal('useStageGate', () => ({ busy: (read: () => boolean) => (busy = read) }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function finish(scoreboard: boolean) {
  return mount(StagePointResult, {
    props: {
      score: {
        home: { team: { id: 'h', name: 'Iran', shortName: 'IRI' }, points: 6, sets: 0 },
        away: { team: { id: 'a', name: 'Taipei', shortName: 'TPE' }, points: 7, sets: 0 },
        setNumber: 1,
      },
      hero: null,
      winner: 'away',
      left: 'home',
      scoreboard,
    },
    global: {
      stubs: { StagePlace: { template: '<div><slot /></div>' }, PointStrip: true },
    },
  })
}

it('frames the winning end without another score or another hold', async () => {
  const view = finish(true)
  expect(view.get('.finish.away .rush.reverse').attributes('aria-hidden')).toBe('true')
  expect(view.find('point-strip-stub').exists()).toBe(false)
  expect(busy()).toBe(false)
  await view.setProps({ left: 'away' })
  expect(view.get('.rush').classes()).not.toContain('reverse')
  await vi.advanceTimersByTimeAsync(POINT_RESULT_MS)
  expect(view.find('.finish').exists()).toBe(false)
  view.unmount()
})

it('keeps a single result strip on the same clock when the corner score is disabled', async () => {
  const view = finish(false)
  expect(view.findAll('point-strip-stub')).toHaveLength(1)
  expect(busy()).toBe(true)
  await vi.advanceTimersByTimeAsync(POINT_RESULT_MS)
  expect(busy()).toBe(false)
  expect(view.find('.finish').exists()).toBe(false)
  view.unmount()
})
