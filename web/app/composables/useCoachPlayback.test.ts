import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { coachDefaults, type MotionFrame } from '~/utils/motionLayers'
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
  const player = scope.run(() =>
    useCoachPlayback({
      run,
      clock,
      layers,
      motion,
      finish,
      fps: ref(60),
      chunk: shallowRef(null),
      touches: shallowRef([]),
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
