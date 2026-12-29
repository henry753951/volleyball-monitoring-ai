import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import ReplayLayerPicker from '~/components/replay/LayerPicker.vue'
import UiTabs from '~/components/ui/Tabs.vue'
import { useLook } from '~/composables/director/useLook'
import { DEFAULT_REPLAY_LAYERS } from '~/composables/replay/useReplayLayers'
import { coachDefaults, motionDefaults, type MotionScope } from '~/utils/replay/motionLayers'
import type { Look } from '~/utils/director/scenarios'
import LookCards from './LookCards.vue'
import LookDetails from './LookDetails.vue'

const global = { components: { UiTabs } }
beforeEach(() => localStorage.clear())

function page(scope: MotionScope) {
  const live = shallowRef<Look>({
    layers: { ...DEFAULT_REPLAY_LAYERS },
    motion: { ...motionDefaults },
  })
  const view = mount(
    defineComponent({
      setup() {
        const state = useLook({
          scope,
          read: () => live.value,
          write: value => (live.value = value),
        })
        return () => h('div', [h(LookCards, { state }), h(LookDetails, { state })])
      },
    }),
    { global },
  )
  const press = (name: string) => view.get(`button[aria-label="${name}"]`).trigger('click')
  return { live, view, press }
}

describe('the scenario cards', () => {
  it('stand on every page and say when a detail was changed', async () => {
    for (const scope of ['stage', 'coach', 'annotation'] as const) {
      const { live, view, press } = page(scope)
      const cards = view.findAll('.look-cards button').map(card => card.attributes('aria-label'))
      expect(cards).toEqual(['轉播', '教練', '技術', '存成我的'])
      await press('教練')
      expect(live.value.motion).toMatchObject({ skeleton: true, projection: true, everyone: false })
      const card = view.get('button[aria-label="教練"]')
      expect(card.attributes()).toMatchObject({ 'aria-pressed': 'true' })
      expect(card.attributes('aria-description')).toBeUndefined()
      expect(card.get('.bones').classes()).toContain('on')
      await press('腳下位置')
      expect(card.attributes('aria-description')).toBe('已調整')
      expect(card.get('.spot').classes()).not.toContain('on')
      await press('存成我的')
      expect(view.get('button[aria-label="我的"]').attributes('aria-pressed')).toBe('true')
      view.unmount()
      localStorage.clear()
    }
  })
  it('does not offer what the picture cannot show', async () => {
    const { live, view } = page('stage')
    live.value = { ...live.value, motion: { ...live.value.motion, view: 'figure' } }
    await nextTick()
    expect(view.get('button[aria-label="球網"]').attributes('disabled')).toBeDefined()
    // Bones belong to one player; the camera shows the whole court and directs itself.
    expect(view.get('button[aria-label="骨架"]').attributes('disabled')).toBeDefined()
    view.unmount()
  })
})

it('gives the coach scenario, picture and replay in one row', async () => {
  const view = mount(ReplayLayerPicker, {
    props: {
      layers: { ...DEFAULT_REPLAY_LAYERS },
      motion: { ...coachDefaults },
      available: true,
      hasMotion: true,
      'onUpdate:motion': (motion: typeof coachDefaults) => view.setProps({ motion }),
      onApply: (layers: typeof DEFAULT_REPLAY_LAYERS) => view.setProps({ layers }),
    },
    global,
  })
  const row = view.get('.main')
  await row.get('button[aria-label="轉播"]').trigger('click')
  expect(view.props()).toMatchObject({ motion: { reprise: 'orbit' }, layers: { map: true } })
  const choose = (group: string, text: string) =>
    row
      .get(`[aria-label="${group}"]`)
      .findAll('button')
      .find(button => button.text() === text)!
      .trigger('click')
  await choose('畫面', '跟拍')
  await choose('播完後', '不重播')
  expect(view.props('motion')).toMatchObject({ view: 'follow', reprise: 'off' })
  expect(row.get('button[aria-label="轉播"]').attributes('aria-description')).toBe('已調整')
  await view.setProps({ layers: { ...view.props('layers'), on: false } })
  expect(row.findAll('.look-cards [aria-pressed="true"]')).toHaveLength(0)
  await choose('畫面', '3D')
  expect(view.props('layers').on).toBe(true)
  view.unmount()
})
