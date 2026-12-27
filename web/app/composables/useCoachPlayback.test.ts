import { mount } from '@vue/test-utils'
import ReplayLayerPicker from '~/components/ReplayLayerPicker.vue'
import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { coachDefaults, type MotionFrame } from '~/utils/motionLayers'
import type { ReplayTouch } from '~/utils/replayTouches'
import { createReplayClock } from '~/utils/replayClock'
import { DEFAULT_REPLAY_LAYERS } from './useReplayLayers'
import { useCoachPlayback } from './useCoachPlayback'

const frame: MotionFrame = { people: [], ball: null, phase: null, group: null }

function setup(forCourt = false) {
  const scope = effectScope()
  const run = ref<string | null>('one')
  const motion = ref({ ...coachDefaults })
  const layers = ref({ ...DEFAULT_REPLAY_LAYERS, on: true, map: true })
  const saveData = ref(false)
  const singleTouch = ref(false)
  const clock = createReplayClock()
  const focus = ref<number | null>(null)
  const timeline = ['0', '16667']
  const finish = vi.fn()
  const touches = shallowRef<ReplayTouch[]>([])
  const player = scope.run(() =>
    useCoachPlayback({
      run,
      clock,
      layers,
      motion,
      finish,
      fps: ref(60),
      chunk: shallowRef(null),
      touches,
      kits: ref({ left: '#fff', right: '#000' }),
      video: shallowRef(null),
      playing: ref(false),
      ended: ref(false),
      rate: ref('1'),
      clipTimeUs: () => timeline,
      focus: () => focus.value,
      singleTouch: () => singleTouch.value,
      court: forCourt ? { saveData } : undefined,
    }),
  )!
  return {
    scope,
    run,
    motion,
    layers,
    saveData,
    singleTouch,
    clock,
    focus,
    player,
    timeline,
    touches,
    finish,
  }
}

describe('shared coach playback', () => {
  it.each([false, true])(
    'keeps full-picture markings only where the source camera is visible (court=%s)',
    async forCourt => {
      const { scope, run, motion, layers, clock, player } = setup(forCourt)
      motion.value.view = 'figure'
      expect(player.wholeCourt.value).toBe(true)
      player.motionProps.value.onAvailability(true)
      expect(player.wholeCourt.value).toBe(true)
      player.motionProps.value.onReady([frame])
      for (const view of ['follow', 'figure', 'split'] as const) {
        motion.value.view = view
        expect(player.wholeCourt.value).toBe(false)
        clock.frame.value = 1
        expect(player.wholeCourt.value).toBe(true)
        clock.frame.value = 0
      }
      motion.value.view = 'window'
      expect(player.wholeCourt.value).toBe(true)
      expect(player.pictureLayers.value.map).toBe(false)
      motion.value.view = 'video'
      expect(player.pictureLayers.value.map).toBe(true)
      expect(layers.value.map).toBe(true)
      run.value = 'two'
      await nextTick()
      expect(player.pickerProps.value.hasMotion).toBeUndefined()
      expect(player.reel.motionFrames.value).toHaveLength(0)
      scope.stop()
    },
  )
  it('preloads the separate court only if permitted and releases data on unload', async () => {
    const { scope, layers, saveData, player } = setup(true)
    layers.value.on = false
    expect(player.motionProps.value.forCourt).toBe(true)
    expect(player.motionVisible.value).toBe(false)
    expect(player.loadMotion.value).toBe(true)
    player.motionProps.value.onReady([frame])
    saveData.value = true
    await nextTick()
    expect(player.loadMotion.value).toBe(false)
    expect(player.reel.motionFrames.value).toHaveLength(0)
    layers.value.on = true
    expect(player.loadMotion.value).toBe(true)
    scope.stop()
  })
  it('preserves the focused player and single-touch stop, independently of replay preference', () => {
    const { scope, motion, layers, singleTouch, focus, player, timeline, finish } = setup()
    focus.value = 0
    singleTouch.value = true
    motion.value.reprise = 'orbit'
    expect(player.motionProps.value.focus).toBe(0)
    expect(player.motionProps.value.timeline).toBe(timeline)
    expect(player.motionProps.value.onOrbitReady).toBe(player.reel.orbitReady)
    expect(player.loadMotion.value).toBe(false)
    expect(player.pickerProps.value.repriseNote).toBe('')
    player.reel.onEnded()
    expect(finish).toHaveBeenCalledOnce()
    singleTouch.value = false
    expect(player.loadMotion.value).toBe(true)
    expect(player.motionVisible.value).toBe(false)
    expect(player.pickerProps.value.repriseNote).toContain('尚未收到')
    player.motionProps.value.onAvailability(false)
    expect(player.pickerProps.value.repriseNote).toContain('沒有動作資料')
    layers.value.on = false
    expect(player.loadMotion.value).toBe(false)
    expect(player.pickerProps.value.repriseNote).toBe('')
    scope.stop()
  })
})

describe('opt-in technical details', () => {
  const sample: MotionFrame = {
    ...frame,
    ball: [9.5, 6, 2.5],
    people: [0, 1].map(id => ({
      id,
      sourceId: id + 30,
      box: [5, 5, 55, 105],
      ground: [-0.5, 5, 0],
      uv: [],
      xyz: Array.from({ length: 17 }, (_, joint) => [0, 0, joint / 10]),
      foot: null,
      height: null,
      airborne: false,
      body: '',
      skill: '',
      action: 'serve',
      detail: 'jump set',
      prob: 0.84,
    })),
  }
  it('only shows the measurements in the expanded data tab and closes them on tab change', async () => {
    const { scope, player, motion, focus } = setup()
    focus.value = 0
    const picker = mount(ReplayLayerPicker, {
      props: { ...player.pickerProps.value, motion: motion.value },
      global: { stubs: { UiSwitch: true } },
    })
    await picker.get('.picker-trigger').trigger('click')
    expect(picker.find('.technical').exists()).toBe(false)
    const tabs = picker.findAll('.tabs button')
    await tabs.find(button => button.text() === '數據')!.trigger('click')
    expect(picker.find('table').exists()).toBe(false)
    await picker.get('.technical button').trigger('click')
    expect(player.motionProps.value.inspect).toBe(true)
    player.motionProps.value.onReady([sample])
    await picker.setProps(player.pickerProps.value)
    expect(picker.findAll('table')).toHaveLength(3)
    expect(picker.get('.measurements').text()).toContain('發球 84%')
    await tabs.find(button => button.text() === '比賽')!.trigger('click')
    expect(picker.find('table').exists()).toBe(false)
    expect(player.motionProps.value.inspect).toBe(false)
    expect(picker.emitted('apply')).toBeUndefined()
    expect(picker.emitted('update:motion')).toBeUndefined()
    picker.unmount()
    scope.stop()
  })
  it('loads data without putting a layer on the video or changing preferences', async () => {
    const { scope, player, layers, motion, focus } = setup()
    layers.value.on = false
    const before = JSON.stringify([layers.value, motion.value])
    expect(player.loadMotion.value).toBe(false)
    player.pickerProps.value.onInspect(true)
    await nextTick()
    expect(player.loadMotion.value).toBe(true)
    expect(player.motionProps.value.inspect).toBe(true)
    expect(player.motionVisible.value).toBe(false)
    focus.value = 0
    player.motionProps.value.onReady([sample])
    expect(player.pickerProps.value.technical).toMatchObject({
      index: 0,
      track: 0,
      source: 30,
      action: '發球 84%',
      ground: ['-0.50', '5.00', '0.00'],
      ball: ['9.50', '6.00', '2.50'],
      wrists: ['0.90', '1.00'],
      ankles: ['1.50', '1.60'],
    })
    player.pickerProps.value.onInspect(false)
    await nextTick()
    expect(player.loadMotion.value).toBe(false)
    expect(player.pickerProps.value.technical).toBeNull()
    expect(player.reel.motionFrames.value).toHaveLength(0)
    expect(JSON.stringify([layers.value, motion.value])).toBe(before)
    scope.stop()
  })
  it('follows the nearest touch or locked player without carrying coordinates across missing frames', () => {
    const { scope, player, touches, clock, focus } = setup(true)
    touches.value = [0, 1].map(trackId => ({
      trackId,
      frame: trackId,
      id: String(trackId),
      index: trackId,
      seconds: trackId / 60,
      label: '發球',
      group: 'serve',
      person: { jersey: String(trackId + 7), name: null },
      side: 'left',
      ball: null,
      kmh: null,
      landing: false,
      result: null,
    }))
    player.motionProps.value.onReady([sample, sample, { ...frame, ball: [3, 4, Number.NaN] }])
    expect(player.pickerProps.value.technical).toBeNull()
    player.pickerProps.value.onInspect(true)
    expect(player.pickerProps.value.technical?.player).toBe('#7')
    clock.frame.value = 1
    expect(player.pickerProps.value.technical?.player).toBe('#8')
    focus.value = 0
    expect(player.pickerProps.value.technical?.track).toBe(0)
    clock.frame.value = 2
    expect(player.pickerProps.value.technical).toMatchObject({
      index: 2,
      track: null,
      source: null,
      wrists: ['—', '—'],
      ball: ['3.00', '4.00', '—'],
    })
    clock.frame.value = 3
    expect(player.pickerProps.value.technical).toBeNull()
    scope.stop()
  })
})
