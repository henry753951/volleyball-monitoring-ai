import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useMotionSettings } from '~/composables/useMotionSettings'
import { motionDefaults, type MotionOptions, type MotionScope } from '~/utils/motionLayers'
import MotionControls from './MotionControls.vue'

const master = ref(true)
vi.mock('~/composables/useAiLayers', () => ({ useAiLayers: () => ({ on: master }) }))
vi.mock('~/composables/useMotionSettings', () => ({ useMotionSettings: vi.fn() }))

function setup(scope: MotionScope = 'stage', overrides: Partial<MotionOptions> = {}) {
  master.value = true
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
    const { control, view, settings } = setup('stage', {
      autoHighlight: false,
      orbitHighlight: false,
      rate: 0.25,
    })
    await control('套用教練').trigger('click')
    expect(settings.value).toMatchObject({
      skeleton: true,
      projection: true,
      autoHighlight: false,
      orbitHighlight: false,
      rate: 0.25,
    })
    await control('標記全員').trigger('click')
    await view.get('.explain').trigger('click')
    expect(view.get('.guide').text()).toContain('動作文字只標擊球員')
    await control('減少抖動').trigger('click')
    expect(settings.value).toMatchObject({
      everyone: true,
      smooth: false,
      skeleton: true,
      projection: true,
    })
    await control('套用對外').trigger('click')
    expect(settings.value).toMatchObject({
      view: 'video',
      lift: true,
      phase: true,
      skeleton: false,
      projection: false,
      smooth: false,
    })
    expect(control('動作與球況').attributes('aria-pressed')).toBe('mixed')
    expect(control('離地高度').attributes('aria-pressed')).toBe('true')
    expect(view.find('[aria-label="分割"]').exists()).toBe(true)
    expect(view.find('[aria-label="全部輪廓"]').exists()).toBe(true)
    expect(view.emitted('activate')).toHaveLength(4)
    view.unmount()
  })

  it('distinguishes individual masks from the whole-scene shortcut', async () => {
    const { control, view, settings } = setup('annotation')
    expect(view.find('[aria-label="套用對外"]').exists()).toBe(false)
    await control('離地高度').trigger('click')
    expect(view.get('.heading').text()).toContain('自訂')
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

it('explains the four presets before selection and keeps camera and highlight controls independent', async () => {
  const playback = {
    view: 'follow' as const,
    zoom: true,
    angle: 43,
    autoHighlight: true,
    orbitHighlight: false,
    rate: 0.25,
  }
  const { view, settings, control } = setup('stage', playback)
  const strip = view.get('.playback')
  expect(strip.text()).toContain('跟拍放大')
  expect(strip.text()).toContain('放大 0.25×')
  expect(strip.text()).not.toContain('3D 環繞')
  expect(control('套用對外').text()).toContain('離地高度')
  expect(control('套用對外').text()).toContain('球況')
  expect(control('套用教練').text()).toContain('骨架')
  expect(control('套用技術').text()).not.toContain('全員')
  for (const name of ['對外', '教練', '技術', '關閉']) {
    await control('套用' + name).trigger('click')
    expect(settings.value).toMatchObject(playback)
    expect(control('套用' + name).attributes('aria-pressed')).toBe('true')
    expect(view.findAll('.presets [aria-pressed="true"]')).toHaveLength(1)
  }
  await control('套用技術').trigger('click')
  await control('放大球員').trigger('click')
  expect(settings.value.zoom).toBe(false)
  expect(control('套用技術').attributes('aria-pressed')).toBe('true')
  await control('腳下位置').trigger('click')
  expect(view.get('.heading').text()).toContain('自訂')
  expect(view.findAll('.presets [aria-pressed="true"]')).toHaveLength(0)
  view.unmount()
})
it('keeps the master off until the operator explicitly restores AI layers', async () => {
  const { view, settings, control } = setup('stage', {
    view: 'figure',
    zoom: true,
    orbitHighlight: true,
  })
  master.value = false
  await control('套用對外').trigger('click')
  await control('骨架連線').trigger('click')
  expect(view.emitted('activate')).toBeUndefined()
  expect(view.get('.disabled').text()).toContain('AI 圖層已關閉')
  expect(view.get('.playback').text()).toContain('可用時 3D 環繞')
  await view.get('.disabled button').trigger('click')
  expect(view.emitted('activate')).toHaveLength(1)
  expect(settings.value).toMatchObject({
    lift: true,
    skeleton: true,
    view: 'figure',
    zoom: true,
    orbitHighlight: true,
  })
  view.unmount()
})
it('shows partial action details and clears every sub-option when switched off', async () => {
  const { view, settings, control } = setup()
  await control('套用技術').trigger('click')
  await control('個人動作').trigger('click')
  expect(control('動作與球況').attributes('aria-pressed')).toBe('mixed')
  await control('動作與球況').trigger('click')
  expect(control('動作與球況').attributes('aria-pressed')).toBe('true')
  await control('動作與球況').trigger('click')
  expect(settings.value).toMatchObject({
    info: false,
    action: false,
    lift: false,
    group: false,
    phase: false,
    ballHeight: false,
    confidence: false,
  })
  view.unmount()
})
