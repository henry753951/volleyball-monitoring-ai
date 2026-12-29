import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import { POINT_RESULT_MS } from '~/utils/replay/pointPlay'
import StageTeams from './StageTeams.vue'

const score = (home: number, away: number, setNumber = 1) => ({
  home: { team: { id: 'h', name: 'Iran', shortName: 'IRI' }, points: home, sets: 0 },
  away: { team: { id: 'a', name: 'Taipei', shortName: 'TPE' }, points: away, sets: 0 },
  setNumber,
})

let busy: () => boolean
beforeEach(() => {
  vi.useFakeTimers()
  for (const key of ['ref', 'watch', 'useTemplateRef', 'nextTick'] as const)
    vi.stubGlobal(key, vue[key])
  vi.stubGlobal('useStageSize', vi.fn())
  vi.stubGlobal('useStageLayout', () => ({ block: vi.fn() }))
  vi.stubGlobal('useStageGate', () => ({ busy: (read: () => boolean) => (busy = read) }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const mountScore = (about: string) =>
  mount(StageTeams, {
    props: { score: score(6, 6), shown: true, about },
    global: {
      stubs: {
        StageServe: true,
        StageFit: { props: ['text'], template: '<span>{{ text }}</span>' },
      },
    },
  })

it.each(['live', 'rally-13'])('shows the scoring team inside its row for %s', async about => {
  const view = mountScore(about)
  expect(busy()).toBe(false)
  await view.setProps({ score: score(6, 7) })
  expect(view.get('.bug__score .bug__winner.away').text()).toBe('Taipei得分')
  expect(view.get('.bug__points.away').text()).toBe('7')
  expect(view.get('.bug__points.home').text()).toBe('6')
  expect(busy()).toBe(true)
  await vi.advanceTimersByTimeAsync(POINT_RESULT_MS - 1)
  await view.setProps({ score: score(6, 7) })
  expect(view.find('.bug__winner').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(view.find('.bug__winner').exists()).toBe(false)
  expect(busy()).toBe(false)
  expect(view.get('.bug__points.away').text()).toBe('7')
  view.unmount()
})

it('never carries an announcement over a cut, set change or hidden scoreboard', async () => {
  const view = mountScore('rally-13')
  await view.setProps({ score: score(7, 6) })
  expect(view.get('.bug__winner.home').text()).toBe('Iran得分')
  await view.setProps({ about: 'rally-14', score: score(7, 7) })
  expect(busy()).toBe(false)
  await view.setProps({ score: score(7, 8, 2) })
  expect(busy()).toBe(false)
  await view.setProps({ score: score(9, 8, 2) })
  expect(busy()).toBe(false)
  await view.setProps({ score: score(10, 8, 2) })
  expect(busy()).toBe(true)
  await view.setProps({ shown: false })
  expect(busy()).toBe(false)
  await view.setProps({ shown: true, score: score(11, 8, 2) })
  expect(view.find('.bug__winner').exists()).toBe(false)
  expect(view.get('.bug__points.home').text()).toBe('11')
  view.unmount()
})

it('moves the ball of the serve when the call of the point is over', async () => {
  const view = mountScore('rally-13')
  await view.setProps({ serving: 'home' })
  const row = () => view.get('stage-serve-stub').attributes('side')
  expect(row()).toBe('home')
  await view.setProps({ score: score(6, 7), serving: 'away' })
  expect(row()).toBe('home')
  await vi.advanceTimersByTimeAsync(POINT_RESULT_MS)
  expect(row()).toBe('away')
  await view.setProps({ serving: null })
  expect(view.find('stage-serve-stub').exists()).toBe(false)
  view.unmount()
})

it('updates the point cell without repeating the call on the upper row', async () => {
  const view = mountScore('single')
  await view.setProps({ announceOnName: true, score: score(6, 7) })
  expect(view.find('.bug__winner').exists()).toBe(false)
  expect(view.get('.bug__points.away.scored').text()).toBe('7')
  expect(busy()).toBe(true)
  await vi.advanceTimersByTimeAsync(POINT_RESULT_MS)
  expect(busy()).toBe(false)
  view.unmount()
})
