import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import Tabs from './Tabs.vue'

const options = [
  { label: '全部', value: 'all', count: 0 },
  { label: '發球', value: 'serve', disabled: true },
  { label: '進攻', value: 'attack', dot: 'red' },
]

describe('UiTabs', () => {
  it('keeps a named tab list and a selected tab when switching between sections', async () => {
    const wrapper = mount(Tabs, {
      props: { modelValue: 'all', variant: 'line', ariaLabel: '球員', options },
    })
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('球員')
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map(t => t.text())).toEqual(['全部0', '發球', '進攻'])
    expect(tabs[0]!.attributes('aria-selected')).toBe('true')
    expect(tabs[1]!.attributes('disabled')).toBeDefined()
    expect(tabs[2]!.get('i').attributes('aria-hidden')).toBe('true')
    await wrapper.setProps({ modelValue: 'attack' })
    expect(wrapper.get('[aria-selected="true"]').text()).toBe('進攻')
    wrapper.unmount()
  })

  it('preserves the separate button semantics and disabled state of filters', async () => {
    const wrapper = mount(Tabs, {
      props: { modelValue: 'attack', ariaLabel: '哪些球', options, as: 'filter', fill: true },
    })
    expect(wrapper.find('[role="tablist"]').exists()).toBe(false)
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('哪些球')
    const choices = wrapper.findAll('button')
    expect(choices.map(node => node.attributes('aria-pressed'))).toEqual(['false', 'false', 'true'])
    await choices[1]!.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    await choices[0]!.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['all']])
    wrapper.unmount()
  })

  it('reveals the chosen item within its own scroller, even when the row is inset', async () => {
    const wrapper = mount(Tabs, {
      props: { modelValue: 'all', ariaLabel: '篩選', options, as: 'filter' },
    })
    const scroller = wrapper.element as HTMLElement
    Object.defineProperties(scroller, { clientWidth: { value: 160 }, scrollWidth: { value: 320 } })
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(150, 80, 160, 44))
    vi.spyOn(wrapper.findAll('button')[2]!.element, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(320, 80, 60, 44),
    )
    await wrapper.setProps({ modelValue: 'attack' })
    await nextTick()
    expect(scroller.scrollLeft).toBeGreaterThanOrEqual(70)
    expect(scroller.scrollTop).toBe(0)
    wrapper.unmount()
  })
})
