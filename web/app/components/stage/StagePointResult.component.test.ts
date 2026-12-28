import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onBeforeUnmount, ref } from 'vue'
import { POINT_RESULT_MS } from '~/utils/pointPlay'
import StagePointMoment from './StagePointMoment.vue'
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

function finish() {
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
    },
    global: { components: { StagePointMoment }, stubs: { StagePointMoment: true } },
  })
}

it('tells the point in the middle, from the end of the court of the winner, and then leaves', async () => {
  const view = finish()
  expect(view.get('.finish.away .rush.reverse').attributes('aria-hidden')).toBe('true')
  const moment = () => view.get('stage-point-moment-stub').attributes()
  expect(moment().winner).toBe('away')
  const before = moment()
  expect(busy()).toBe(true)
  await view.setProps({ left: 'away' })
  expect(view.get('.rush').classes()).not.toContain('reverse')
  expect(moment()).not.toEqual(before)
  await vi.advanceTimersByTimeAsync(POINT_RESULT_MS)
  expect(busy()).toBe(false)
  expect(view.find('.finish').exists()).toBe(false)
  view.unmount()
})
