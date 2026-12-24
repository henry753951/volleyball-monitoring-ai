import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import CoachBallRouteMap from './CoachBallRouteMap.vue'
import type { CoachPlayerActionEvent } from '~/utils/coachPlayerActions'

const events: CoachPlayerActionEvent[] = [
  {
    id: 'route-1',
    rallyId: 'rally-1',
    setNumber: 1,
    rallyOrdinal: 3,
    analysisRunId: 'run-1',
    trackId: 8,
    anchorTimeUs: '8400000',
    actionKey: 'spike',
    actionLabel: '殺球',
    actionConfidence: null,
    resultKey: 'success',
    routeStart: { x: -0.06, y: 0.24 },
    routeEnd: { x: 1.04, y: 0.79 },
    courtSide: 'left',
    outcome: 'won',
  },
]

describe('CoachBallRouteMap', () => {
  it('draws a route from where it was hit to where it landed, without clamping', () => {
    const wrapper = mount(CoachBallRouteMap, { props: { events, label: '殺球' } })

    expect(wrapper.findAll('.route')).toHaveLength(1)
    expect(Number(wrapper.find('.route__start').attributes('cx'))).toBeCloseTo(-108)
    expect(Number(wrapper.find('.route__start').attributes('cy'))).toBeCloseTo(216)
    expect(Number(wrapper.find('.route__end').attributes('cx'))).toBeCloseTo(1872)
    expect(Number(wrapper.find('.route__end').attributes('cy'))).toBeCloseTo(711)
    expect(wrapper.text()).toContain('1 條球路 · 1 個落點')
  })

  it('does not turn the court for the side of the hit', () => {
    const wrapper = mount(CoachBallRouteMap, {
      props: { events: [{ ...events[0]!, courtSide: 'right' }], label: '殺球' },
    })
    expect(Number(wrapper.find('.route__start').attributes('cx'))).toBeCloseTo(-108)
  })

  it('leaves out a position far outside the hall', () => {
    const wrapper = mount(CoachBallRouteMap, {
      props: { events: [{ ...events[0]!, routeStart: { x: -48, y: 518 } }], label: '殺球' },
    })
    expect(wrapper.findAll('.route')).toHaveLength(0)
    expect(wrapper.text()).toContain('0 條球路 · 1 個落點')
    expect(wrapper.text()).toContain('沒有球路')
  })

  it('names both sides, with a plain word until the teams are known', () => {
    const plain = mount(CoachBallRouteMap, { props: { events, label: '殺球' } })
    expect(plain.text()).toContain('左側')
    expect(plain.text()).toContain('右側')
    const named = mount(CoachBallRouteMap, {
      props: {
        events,
        label: '殺球',
        sideLabels: {
          left: { teamShortName: 'IRI', teamName: 'Iran' },
          right: { teamShortName: 'PAK' },
        },
      },
    })
    expect(named.text()).toContain('Iran')
    expect(named.text()).toContain('PAK')
  })

  it('marks a failed hit with a cross', () => {
    const wrapper = mount(CoachBallRouteMap, {
      props: { events: [{ ...events[0]!, outcome: 'lost' }], label: '殺球' },
    })
    expect(wrapper.get('.route--lost path.route__end').attributes('d')).toContain('L')
    expect(wrapper.get('.route').attributes('aria-label')).toContain('失敗')
  })

  it('opens the hit and says which one is under the finger', async () => {
    const wrapper = mount(CoachBallRouteMap, { props: { events, label: '殺球' } })
    const route = wrapper.get('.route')

    await route.trigger('pointerenter')
    expect(wrapper.get('header p').text()).toBe('第 3 回合 · 殺球 · 成功')
    await route.trigger('pointerleave')
    await route.trigger('click')

    expect(wrapper.emitted('focus')).toEqual([[events[0]], [null]])
    expect(wrapper.emitted('select')).toEqual([[events[0]]])
  })

  it('fades the others only when the chosen hit is on this court', async () => {
    const wrapper = mount(CoachBallRouteMap, {
      props: { events, label: '殺球', selectedEventId: 'somewhere-else' },
    })
    expect(wrapper.find('.is-faded').exists()).toBe(false)
  })

  it('counts landings per zone and keeps a ball outside the lines outside', async () => {
    const wrapper = mount(CoachBallRouteMap, {
      props: {
        events: [events[0]!, { ...events[0]!, id: 'route-2', routeEnd: { x: 0.9, y: 0.5 } }],
        label: '全部球種',
      },
    })
    await wrapper.findAll('header button')[1]!.trigger('click')

    expect(wrapper.find('.route-map__court').attributes('data-mode')).toBe('landings')
    expect(wrapper.findAll('.landing')).toHaveLength(2)
    expect(Number(wrapper.find('.landing').attributes('cx'))).toBeCloseTo(1872)
    expect(wrapper.findAll('.zone-count').map(zone => zone.text())).toEqual(['1'])
  })
})
