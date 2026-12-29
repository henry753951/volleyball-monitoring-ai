import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import SideNames from './SideNames.vue'

it('expands only the winning plate, from the correct edge after changing ends', async () => {
  const home = { name: 'Iran', side: 'home' } as const
  const away = { name: 'Taipei', side: 'away' } as const
  const view = mount(SideNames, { props: { left: home, right: away } })
  expect(view.find('.point').exists()).toBe(false)
  await view.setProps({ scored: 'away' })
  expect(view.get('.right .point').attributes('aria-label')).toBe('Taipei 得分')
  expect(view.findAll('.point')).toHaveLength(1)
  await view.setProps({ left: away, right: home })
  expect(view.get('.away').text()).toBe('Taipei得分')
  expect(view.find('.right .point').exists()).toBe(false)
  await view.setProps({ scored: null })
  expect(view.text()).toBe('TaipeiIran')
})
