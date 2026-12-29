import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import { planHighlight } from '~/utils/replay/highlightScript'
import StageClip from './StageClip.vue'

const Overlay = vue.defineComponent({
  props: ['highlight', 'allowHighlight', 'wide', 'wanted', 'waiting', 'clipFrom'],
  emits: ['candidate', 'orbitReady'],
  setup: () => () => vue.h('div'),
})
const Held = vue.defineComponent({
  setup(_, { expose }) {
    expose({ hold: vi.fn() })
    return () => vue.h('div')
  },
})

beforeEach(() => {
  vi.useFakeTimers()
  for (const name of [
    'computed',
    'onBeforeUnmount',
    'onMounted',
    'ref',
    'shallowRef',
    'useTemplateRef',
    'watch',
  ] as const)
    vi.stubGlobal(name, vue[name])
  vi.stubGlobal('useStageGate', () => ({ settled: async () => true }))
  vi.stubGlobal('useStageVideo', () => ({
    src: vue.ref('/clip'),
    state: vue.ref('ready'),
    progress: vue.ref(1),
  }))
  vi.stubGlobal('useStalledVideo', () => undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setup({ auto = true, long = false, loop = false, rate = 1, on = true } = {}) {
  const settings = vue.ref({ autoHighlight: auto, orbitHighlight: true, rate: 0.4 })
  vi.stubGlobal('useMotionSettings', () => settings)
  const view = mount(StageClip as never, {
    props: {
      src: '/clip',
      from: 2,
      to: 7,
      hit: long ? undefined : 4,
      rate,
      loop,
      decidedAt: loop ? undefined : 4,
      overlay: { rallyId: 'one', layers: { on } },
    } as never,
    global: { components: { StageHeld: Held, StageOverlay: Overlay } },
  })
  const video = view.get('video').element
  Object.defineProperty(video, 'duration', { value: 10 })
  const overlay = view.getComponent(Overlay)
  const at = async (seconds: number) => {
    video.currentTime = seconds
    await vi.advanceTimersByTimeAsync(20)
    return overlay.props('highlight')
  }
  const select = (seconds = 4) =>
    overlay.vm.$emit('candidate', {
      seconds,
      trackId: 0,
      hitFrame: 120,
      flightEndFrame: 132,
      landed: true,
      freezeAt: seconds,
      twin: true,
      script: planHighlight({ hit: seconds, dead: seconds + 1, film: 10 }),
    })
  return {
    view,
    settings,
    video,
    overlay,
    at,
    select,
    controls: view.vm as unknown as { seek(at: number): void; toggle(): void },
  }
}

it('plays the whole of a long passage before its highlight', async () => {
  const { view, video, overlay, at, select } = setup({ long: true, rate: 0.5 })
  expect(overlay.props('allowHighlight')).toBe(true)
  expect(await at(3.85)).toBeNull()
  select()
  expect(await at(4)).toBeNull()
  expect(video.playbackRate).toBe(0.5)
  expect(await at(6.98)).toBeNull()
  expect(view.emitted('decided')).toBeUndefined()
  expect(await at(7)).toMatchObject({ trackId: 0, hitFrame: 120 })
  expect(view.emitted('decided')).toBeUndefined()
  expect(video.currentTime).toBeCloseTo(3)
  expect(video.playbackRate).toBe(0.5)
  expect(view.emitted('done')).toBeUndefined()
  overlay.vm.$emit('orbitReady', true)
  await view.get('video').trigger('ended') // a late event from the first pass
  expect(await at(3.7)).toMatchObject({ at: 3.7 })
  expect(video.playbackRate).toBe(0.4)
  expect(await at(4.06)).toMatchObject({ impact: 0, flightEndFrame: 132, landed: true })
  expect(video.currentTime).toBe(4)
  await vi.advanceTimersByTimeAsync(700)
  expect(await at(6.25)).toBeNull()
  expect(video.playbackRate).toBe(0.5)
  expect(overlay.props('wide')).toBe(true)
  await view.get('video').trigger('ended')
  expect(view.emitted('decided')).toHaveLength(1)
  expect(view.emitted('done')).toHaveLength(1)
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  view.unmount()
})

it('shows a point of a reel once, also when its figures come too late', async () => {
  const { view, at, select, video } = setup()
  expect(view.emitted('state')).toEqual([['loading']])
  await vi.advanceTimersByTimeAsync(3_100)
  expect(view.emitted('state')).toEqual([['loading'], ['ready']])
  await at(3.85)
  select()
  expect(await at(7)).toBeNull()
  expect(video.currentTime).toBe(7)
  expect(view.emitted('done')).toHaveLength(1)
  expect(view.emitted('closeUp')).toBeUndefined()
  view.unmount()
})

it.each(['off', 'layers', 'missing', 'outside'] as const)(
  'plays once at normal speed when automatic replay is unavailable (%s)',
  async reason => {
    const { view, at, video, select } = setup({ auto: reason !== 'off', on: reason !== 'layers' })
    if (reason !== 'missing') select(reason === 'outside' ? 1 : 4)
    expect(await at(4)).toBeNull()
    expect(video.playbackRate).toBe(1)
    expect(await at(7)).toBeNull()
    expect(video.currentTime).toBe(7)
    expect(video.pause).toHaveBeenCalledOnce()
    expect(view.emitted('done')).toHaveLength(1)
    expect(view.emitted('closeUp')).toBeUndefined()
    view.unmount()
  },
)

it('announces a short source ending just after the winning contact exactly once', async () => {
  const { view, video } = setup({ auto: false })
  video.currentTime = 4.15
  await view.get('video').trigger('ended')
  await view.get('video').trigger('ended')
  expect(view.emitted('decided')).toHaveLength(1)
  expect(view.emitted('done')).toHaveLength(1)
  view.unmount()
})

it('holds the impact for pause and cancels only the reprise on a seek', async () => {
  const { view, video, overlay, at, select, controls } = setup({ long: true })
  select()
  await at(7)
  overlay.vm.$emit('orbitReady', true)
  await at(4)
  controls.toggle()
  const shot = overlay.props('highlight')
  await vi.advanceTimersByTimeAsync(2000)
  expect(overlay.props('highlight')).toEqual(shot)
  controls.seek(3)
  await vue.nextTick()
  expect(video.currentTime).toBe(3)
  expect(overlay.props('highlight')).toBeNull()
  expect(video.playbackRate).toBe(1)
  controls.toggle()
  expect(await at(7)).toBeNull()
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  expect(view.emitted('done')).toHaveLength(1)
  view.unmount()
})

it('ends once when the director switches off the slow fallback', async () => {
  const { view, at, select, settings } = setup({ long: true })
  select()
  await at(7)
  expect(await at(3.9)).toMatchObject({ slow: true })
  settings.value.autoHighlight = false
  await vi.advanceTimersByTimeAsync(100)
  expect(view.emitted('done')).toHaveLength(1)
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  view.unmount()
})

it('retains the looping player card slowdown without adding a second pass', async () => {
  const { view, at, video, select } = setup({ loop: true })
  select()
  expect(await at(4)).toBeNull()
  expect(video.playbackRate).toBe(0.4)
  expect(await at(7)).toBeNull()
  expect(video.currentTime).toBe(2)
  expect(video.playbackRate).toBe(1)
  expect(view.emitted('done')).toBeUndefined()
  view.unmount()
})

it.each([true, false])(
  'keeps reel highlights on the camera when 3D is off (long=%s)',
  async long => {
    const { view, settings, select, overlay, video, at } = setup({ long })
    settings.value.orbitHighlight = false
    select()
    if (long) expect(await at(4)).toBeNull()
    expect(await at(long ? 7 : 2.02)).toMatchObject({ slow: true, trackId: 0 })
    overlay.vm.$emit('orbitReady', true)
    expect(await at(3.6)).toMatchObject({ slow: true })
    expect(await at(4.02)).toMatchObject({ slow: true, impact: expect.any(Number) })
    expect(video.currentTime).toBeCloseTo(4.02)
    expect(video.playbackRate).toBe(0.4)
    await vi.advanceTimersByTimeAsync(700)
    expect(await at(6.25)).toBeNull()
    expect(view.emitted('done')).toHaveLength(1)
    expect(view.emitted('closeUp')).toEqual([[true], [false]])
    view.unmount()
  },
)

it('tells a winning hit by its highlight alone when the figures are there in time', async () => {
  const { view, at, select, video } = setup()
  select()
  expect(await at(2.02)).toMatchObject({ hitFrame: 120 })
  expect(video.currentTime).toBeCloseTo(3)
  expect(await at(6.25)).toBeNull()
  expect(view.emitted('decided')).toHaveLength(1)
  expect(view.emitted('done')).toHaveLength(1)
  view.unmount()
})

it('warms the requested reel window when its source arrives without starting video', async () => {
  const state = vue.ref('loading')
  vi.stubGlobal('useStageVideo', () => ({ src: vue.ref('/clip'), state, progress: vue.ref(0) }))
  const { view, video, overlay } = setup()
  await view.setProps({ active: false } as never)
  expect(overlay.props()).toMatchObject({ wanted: true, waiting: true, clipFrom: 2 })
  expect(video.play).not.toHaveBeenCalled()
  state.value = 'failed'
  await vue.nextTick()
  expect(overlay.props('wanted')).toBe(false)
  view.unmount()
})
