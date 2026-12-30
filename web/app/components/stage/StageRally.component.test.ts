import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import type { StagePlayer } from '~/lib/stage/stageLink'
import type { StageCloseUp } from '~/utils/stage/stageCloseUp'
import { STAGE_COVERED } from '~/composables/stage/useStagePlaying'
import { planHighlight } from '~/utils/replay/highlightScript'
import StageRally from './StageRally.vue'

const { defineComponent, h, nextTick, ref } = vue
const Overlay = defineComponent({
  props: ['view', 'highlight', 'allowHighlight', 'wanted', 'waiting'],
  emits: ['candidate', 'orbitReady'],
  setup: () => () => h('div'),
})
const Held = defineComponent({
  setup(_, { expose }) {
    expose({ hold: () => undefined })
    return () => h('div')
  },
})
const chosen = (freezeAt = 4) => ({
  seconds: 4,
  trackId: 3,
  hitFrame: 120,
  freezeAt,
  twin: true,
  // Slow from 3.55 and the twin from 3.8 on; back at 4.3, dead at 5 and over at 6.2.
  script: planHighlight({ hit: 4, dead: 5, film: 10 }),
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
    src: ref('/clip'),
    state: ref('ready'),
    progress: ref(1),
  }))
  vi.stubGlobal('useStalledVideo', () => undefined)
  vi.stubGlobal('useMotionSettings', () => ref({ replays: ['orbit'], rate: 0.4 }))
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function rally(allowHighlight = true, covered = ref(false)) {
  const view = mount(StageRally as never, {
    props: {
      match: { rallies: [] },
      analytics: null,
      rallyId: 'one',
      playing: true,
      colors: {},
      level: 0,
      layers: { on: true },
      allowHighlight,
    } as never,
    global: {
      provide: { [STAGE_COVERED as symbol]: covered },
      components: { StageHeld: Held, StageOverlay: Overlay },
    },
  })
  await nextTick()
  const video = view.get('video')
  Object.defineProperty(video.element, 'duration', { value: 10 })
  const overlay = view.getComponent(Overlay)
  const player = view.vm as unknown as StagePlayer
  return {
    view,
    video: video.element,
    select: (freezeAt?: number) => overlay.vm.$emit('candidate', chosen(freezeAt)),
    clear: () => overlay.vm.$emit('candidate', null),
    orbitReady: (value = true) => overlay.vm.$emit('orbitReady', value),
    highlight: () => overlay.props('highlight') as StageCloseUp | null,
    view3d: () => overlay.props('view') as string | null,
    end: () => video.trigger('ended'),
    transport: player.transport,
    control: player.control,
  }
}

it('replays just the hit, holds the impact through a manual pause and then ends once', async () => {
  const { view, video, select, highlight, end, control, transport, orbitReady } = await rally()
  select()
  expect(transport()).toMatchObject({ part: 0, parts: 2 })
  await end()
  orbitReady()
  expect(view.emitted('closeUp')).toEqual([[true]])
  expect(video.currentTime).toBeCloseTo(3)
  expect(video.playbackRate).toBe(1)
  expect(transport()).toMatchObject({ part: 1, parts: 2, ended: false })
  video.currentTime = 3.7
  await vi.advanceTimersByTimeAsync(20)
  expect(video.playbackRate).toBe(0.4)
  video.currentTime = 4.06
  await vi.advanceTimersByTimeAsync(200)
  expect(video.currentTime).toBe(4)
  expect(highlight()).toMatchObject({ trackId: 3, at: 4 })
  const impact = highlight()?.impact
  expect(impact).toBeGreaterThan(0)
  control({ action: 'toggle' })
  await vi.advanceTimersByTimeAsync(1400)
  expect(highlight()?.impact).toBe(impact)
  control({ action: 'toggle' })
  await vi.advanceTimersByTimeAsync(1500)
  expect(highlight()).toMatchObject({ struck: true })
  expect(highlight()?.impact).toBeUndefined()
  video.currentTime = 6.25
  await vi.advanceTimersByTimeAsync(50)
  expect(video.playbackRate).toBe(1)
  expect(view.emitted('decided')).toHaveLength(1)
  expect(view.emitted('ended')).toHaveLength(1)
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  await end()
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
})

it('does not append another replay after a seek during impact', async () => {
  const { view, video, select, control, end, highlight, transport, orbitReady } = await rally()
  select()
  control({ action: 'next' })
  orbitReady()
  video.currentTime = 4
  await vi.advanceTimersByTimeAsync(200)
  control({ action: 'seek', at: 8 })
  await vi.advanceTimersByTimeAsync(1300)
  expect(highlight()).toBeNull()
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  expect(transport()).toMatchObject({ at: 8, parts: 1, part: 0, ended: false })
  expect(video.playbackRate).toBe(1)
  await end()
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
})

it('lets next skip the reprise and previous restart the original', async () => {
  const { view, select, control, transport } = await rally()
  select()
  control({ action: 'next' })
  control({ action: 'previous' })
  expect(transport()).toMatchObject({ at: 0, part: 0, parts: 2 })
  control({ action: 'next' })
  control({ action: 'next' })
  expect(view.emitted('ended')).toHaveLength(1)
  expect(transport().ended).toBe(true)
  view.unmount()
})

it('does not wait for missing data or append a replay on a continuous programme', async () => {
  for (const enabled of [true, false]) {
    const { view, select, end, transport } = await rally(enabled)
    if (!enabled) select()
    await end()
    expect(view.emitted('ended')).toHaveLength(1)
    expect(transport()).toMatchObject({ parts: 1, ended: true })
    view.unmount()
  }
})

it('finishes if the motion run disappears mid-replay', async () => {
  const { view, select, end, clear, highlight } = await rally()
  select()
  await end()
  clear()
  await vi.advanceTimersByTimeAsync(100)
  expect(highlight()).toBeNull()
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
})

it('goes back inside the contact frame when a slow page ran past it', async () => {
  const { view, select, control, video, highlight, orbitReady } = await rally()
  select(4 + 0.25 / 30)
  control({ action: 'next' })
  orbitReady()
  video.currentTime = 4.08
  await vi.advanceTimersByTimeAsync(50)
  expect(video.currentTime).toBeCloseTo(4 + 0.25 / 30, 6)
  expect(highlight()?.impact).toBeDefined()
  view.unmount()
})

it('keeps the rhythm on the footage without a backwards seek when the renderer is late', async () => {
  const { view, video, select, control, highlight, orbitReady } = await rally()
  select()
  control({ action: 'next' })
  video.currentTime = 3.85
  await vi.advanceTimersByTimeAsync(60)
  expect(highlight()).toMatchObject({ slow: true })
  expect(video.pause).not.toHaveBeenCalled()
  orbitReady()
  video.currentTime = 4.02
  await vi.advanceTimersByTimeAsync(80)
  expect(highlight()?.slow).toBe(true)
  expect(highlight()?.impact).toBeGreaterThan(0)
  expect(video.currentTime).toBe(4.02)
  expect(video.pause).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(700)
  expect(highlight()).toMatchObject({ slow: true, struck: true })
  control({ action: 'next' })
  await nextTick()
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
})

it('releases a failed impact only after the director resumes, and forgets readiness on restart', async () => {
  const { view, video, select, control, highlight, orbitReady } = await rally()
  select()
  control({ action: 'next' })
  orbitReady()
  video.currentTime = 4.01
  await vi.advanceTimersByTimeAsync(120)
  expect(highlight()?.impact).toBeDefined()
  control({ action: 'toggle' })
  const count = vi.mocked(video.play).mock.calls.length
  orbitReady(false)
  await vi.advanceTimersByTimeAsync(150)
  expect(video.play).toHaveBeenCalledTimes(count)
  control({ action: 'toggle' })
  await vi.advanceTimersByTimeAsync(700)
  expect(video.play).toHaveBeenCalledTimes(count + 1)
  expect(highlight()?.slow).toBe(true)
  orbitReady()
  control({ action: 'previous' })
  await nextTick()
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  control({ action: 'next' })
  video.currentTime = 4.01
  await vi.advanceTimersByTimeAsync(80)
  expect(highlight()?.slow).toBe(true)
  view.unmount()
})

it('plays the selected second pass before a repeated rally restarts', async () => {
  const { view, select, highlight, end, control } = await rally()
  await view.setProps({ again: true } as never)
  select()
  await end()
  expect(highlight()?.hitFrame).toBe(120)
  control({ action: 'next' })
  await nextTick()
  expect(view.emitted('restarted')).toHaveLength(1)
  expect(highlight()).toBeNull()
  view.unmount()
})

it('keeps the second pass and its own speed without entering 3D or rewinding at contact', async () => {
  const settings = ref({ replays: ['slow'], rate: 0.25, view: 'follow' })
  vi.stubGlobal('useMotionSettings', () => settings)
  const { view, video, select, highlight, end, orbitReady, transport } = await rally()
  select()
  expect(highlight()).toBeNull()
  await end()
  expect(highlight()).toMatchObject({ slow: true, at: 3 })
  expect(transport()).toMatchObject({ part: 1, parts: 2 })
  orbitReady()
  video.currentTime = 4.02
  await vi.advanceTimersByTimeAsync(60)
  expect(video.currentTime).toBeCloseTo(4.02)
  expect(highlight()?.impact).toBeGreaterThan(0)
  expect(video.playbackRate).toBe(0.25)
  video.currentTime = 6.25
  await vi.advanceTimersByTimeAsync(60)
  expect(video.playbackRate).toBe(1)
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
})

it('releases an orbit on request and waits until the next highlight to enable it again', async () => {
  const settings = ref({ replays: ['orbit'], rate: 0.4 })
  vi.stubGlobal('useMotionSettings', () => settings)
  const { view, video, select, highlight, end, orbitReady } = await rally()
  select()
  await end()
  orbitReady()
  video.currentTime = 4.05
  await vi.advanceTimersByTimeAsync(100)
  expect(highlight()?.impact).toBeGreaterThan(0)
  const calls = vi.mocked(video.play).mock.calls.length
  settings.value.replays = ['slow']
  await vi.advanceTimersByTimeAsync(50)
  expect(highlight()).toMatchObject({ slow: true })
  await vi.advanceTimersByTimeAsync(600)
  expect(video.play).toHaveBeenCalledTimes(calls + 1)
  settings.value.replays = ['orbit']
  video.currentTime = 4.2
  await vi.advanceTimersByTimeAsync(60)
  expect(highlight()).toMatchObject({ slow: true, struck: true })
  expect(video.currentTime).toBe(4.2)
  view.unmount()
})

it('loads and rewinds behind the doors without spending the serve, respecting a manual pause', async () => {
  const covered = ref(true)
  const { view, video, control } = await rally(true, covered)
  control({ action: 'restart' })
  expect(video.currentTime).toBe(0)
  expect(video.play).not.toHaveBeenCalled()
  covered.value = false
  await nextTick()
  expect(video.play).toHaveBeenCalledOnce()
  covered.value = true
  await nextTick()
  control({ action: 'toggle' })
  covered.value = false
  await nextTick()
  expect(video.play).toHaveBeenCalledOnce()
  view.unmount()
})

it('prepares the overlay while the rally video is loading and releases it on failure', async () => {
  const state = ref('loading')
  const src = ref<string | null>(null)
  vi.stubGlobal('useStageVideo', () => ({ src, state, progress: ref(0) }))
  const view = mount(StageRally as never, {
    props: {
      match: { rallies: [] },
      analytics: null,
      rallyId: 'one',
      playing: false,
      colors: {},
      level: 0,
      layers: { on: true },
    } as never,
    global: { components: { StageHeld: Held, StageOverlay: Overlay } },
  })
  const overlay = view.getComponent(Overlay)
  expect(overlay.props()).toMatchObject({ wanted: true, waiting: true })
  await view.setProps({ wait: true } as never)
  expect(overlay.props('wanted')).toBe(false)
  src.value = '/clip'
  await nextTick()
  expect(overlay.props('wanted')).toBe(true)
  expect(view.get('video').element.play).not.toHaveBeenCalled()
  state.value = 'failed'
  await nextTick()
  expect(overlay.props('wanted')).toBe(false)
  view.unmount()
})

it('tells the point again in every way that was chosen, and decides it once at the end', async () => {
  const settings = ref({ replays: ['orbit', 'slow', 'figure'], rate: 0.4 })
  vi.stubGlobal('useMotionSettings', () => settings)
  const { view, video, select, highlight, view3d, end, transport, orbitReady } = await rally()
  select()
  expect(transport()).toMatchObject({ part: 0, parts: 4 })
  await end()
  const passes: unknown[] = []
  for (let part = 1; part <= 3; part += 1) {
    expect(transport()).toMatchObject({ part, parts: 4 })
    orbitReady()
    await nextTick()
    passes.push(view3d() ?? (highlight()?.slow ? 'slow' : 'orbit'))
    video.currentTime = 4.02
    await vi.advanceTimersByTimeAsync(900)
    expect(view.emitted('decided')).toBeUndefined()
    video.currentTime = 6.25
    await vi.advanceTimersByTimeAsync(60)
  }
  expect(passes).toEqual(['orbit', 'slow', 'figure'])
  expect(view.emitted('decided')).toHaveLength(1)
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
})
