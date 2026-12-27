import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useMotionSettings } from '~/composables/useMotionSettings'
import { motionDefaults, type MotionOptions, type MotionScope } from '~/utils/motionLayers'
import MotionControls from './MotionControls.vue'

vi.mock('~/composables/useMotionSettings', () => ({ useMotionSettings: vi.fn() }))

function setup(scope: MotionScope = 'stage', overrides: Partial<MotionOptions> = {}) {
  const settings = ref<MotionOptions>({ ...motionDefaults, ...overrides })
  vi.mocked(useMotionSettings).mockReturnValue(settings)
  const view = mount(MotionControls, { props: { scope } })
  const control = (name: string) => view.get('button[aria-label="' + name + '"]')
  return { view, settings, control }
}

describe('MotionControls', () => {
  it('lets operators read every option in place without changing the programme', async () => {
    const { view, settings } = setup()
    const help = view.get('.explain')
    expect(help.attributes('aria-expanded')).toBe('false')
    expect(view.find('.choices small').exists()).toBe(false)
    await help.trigger('click')
    expect(help.attributes('aria-expanded')).toBe('true')
    expect(view.text()).toContain('球員正下方')
    expect(view.text()).toContain('播放速度不變')
    expect(view.text()).toContain('球員、球、球網和場地')
    for (const button of view.findAll('.choices button')) {
      expect(button.get('small').text()).toBe(button.attributes('aria-description'))
    }
    expect(view.find('[role="tooltip"], [title]').exists()).toBe(false)
    await help.trigger('click')
    expect(view.find('.choices small').exists()).toBe(false)
    expect(settings.value).toEqual(motionDefaults)
    expect(view.emitted('activate')).toBeUndefined()
    view.unmount()
  })

  it('keeps per-player switches independent from the audience and playback settings', async () => {
    const { control, view, settings } = setup('stage', { autoHighlight: false, rate: 0.25 })
    await control('套用教練').trigger('click')
    expect(settings.value).toMatchObject({
      skeleton: true,
      projection: true,
      autoHighlight: false,
      rate: 0.25,
    })
    await control('標記全員').trigger('click')
    expect(view.get('.guide').text()).toContain('動作文字只標擊球員')
    await control('減少抖動').trigger('click')
    expect(settings.value).toMatchObject({
      everyone: true,
      smooth: false,
      skeleton: true,
      projection: true,
    })
    await control('套用對外').trigger('click')
    expect(settings.value.view).toBe('follow')
    expect(view.get('.guide').text()).toContain('切回「原片」')
    expect(view.find('[aria-label="分割"]').exists()).toBe(false)
    expect(view.find('[aria-label="全部輪廓"]').exists()).toBe(false)
    expect(view.emitted('activate')).toHaveLength(4)
    view.unmount()
  })

  it('distinguishes individual masks from the whole-scene shortcut', async () => {
    const { control, view, settings } = setup('annotation')
    expect(view.find('[aria-label="套用對外"]').exists()).toBe(false)
    await control('身體分區').trigger('click')
    expect(control('全部輪廓').attributes('aria-pressed')).toBe('mixed')
    expect(settings.value).toMatchObject({ masks: true, parts: true, maskNet: false })
    await control('全部輪廓').trigger('click')
    expect(control('全部輪廓').attributes('aria-pressed')).toBe('true')
    expect(settings.value).toMatchObject({
      maskNet: true,
      maskCourt: true,
      maskBall: true,
      parts: true,
    })
    await control('全部輪廓').trigger('click')
    expect(settings.value).toMatchObject({
      masks: false,
      parts: false,
      maskCourt: false,
      maskNet: false,
      maskBall: false,
    })
    view.unmount()
  })
})
