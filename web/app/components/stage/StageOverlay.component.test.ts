import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import { STAGE_PREVIEW_HIDDEN } from '~/lib/stage/stageLink'
import { STAGE_LEVEL } from '~/utils/stage/stageLevel'
import { planHighlight } from '~/utils/replay/highlightScript'
import StageOverlay from './StageOverlay.vue'

const { defineComponent, h, nextTick, ref } = vue
const Motion = defineComponent({
  props: ['frame', 'fps', 'suspended', 'highlight'],
  emits: ['ready', 'orbitReady'],
  setup: () => () => h('div'),
})

const shot = {
  hitFrame: 33,
  trackId: 2,
  impact: 0.45,
  at: 1.1,
  script: planHighlight({ hit: 1.1, dead: 2, film: 9 }),
}

beforeEach(() => {
  for (const name of [
    'computed',
    'inject',
    'onBeforeUnmount',
    'ref',
    'shallowRef',
    'useTemplateRef',
    'watch',
  ] as const)
    vi.stubGlobal(name, vue[name])
  vi.stubGlobal('useDataSaver', () => ({ active: ref(false) }))
  vi.stubGlobal('useMotionSettings', () =>
    ref({ view: 'video', skeleton: true, autoHighlight: true }),
  )
  vi.stubGlobal('useStageReplay', () => ref(null))
  vi.stubGlobal('useStageGate', () => ({ busy: vi.fn() }))
  vi.stubGlobal('useStageLayout', () => ({ taken: () => [] }))
  vi.stubGlobal('useAnalysisFrameChunks', () => ({
    manifest: ref({
      chunk_frame_count: 60,
      video: { fps: { num: 60, den: 2 }, total_frames: '300' },
    }),
    currentChunk: ref(null),
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function overlay() {
  const hidden = ref(false)
  const video = document.createElement('video')
  Object.defineProperty(video, 'duration', { value: 10 })
  let callback: VideoFrameRequestCallback
  video.requestVideoFrameCallback = cb => {
    callback = cb
    return 42
  }
  video.cancelVideoFrameCallback = vi.fn()
  let paused = false
  Object.defineProperty(video, 'paused', { get: () => paused })
  const draw = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    canvas: document.createElement('canvas'),
    clearRect: vi.fn(),
    setTransform: draw,
  } as unknown as CanvasRenderingContext2D)
  const view = mount(StageOverlay, {
    props: {
      video,
      rallyId: 'one',
      match: { teams: [], rallies: [] },
      analytics: null,
      colors: {},
      layers: { on: true },
      level: STAGE_LEVEL.halfRate,
      wanted: true,
      allowHighlight: true,
    } as never,
    global: {
      provide: { [STAGE_PREVIEW_HIDDEN]: hidden },
      components: { MotionLayer: Motion },
      stubs: { StageCall: true, StagePlace: true, StageSpeed: true, StageMiniCourt: true },
    },
  })
  await nextTick()
  const motion = view.getComponent(Motion)
  return {
    view,
    video,
    hidden,
    draw,
    motion,
    async present(at: number) {
      video.currentTime = at
      callback(0, { mediaTime: at } as VideoFrameCallbackMetadata)
      await nextTick()
    },
    async pause() {
      paused = true
      video.dispatchEvent(new Event('pause'))
      await nextTick()
    },
  }
}

it('flushes a skipped presentation on pause and refreshes even without another presentation after seek', async () => {
  const { view, video, motion, present, pause, draw } = await overlay()
  expect(motion.props('fps')).toBe(30)
  await present(1)
  await present(1.033)
  expect(motion.props('frame')()).toBe(30)
  await pause()
  expect(motion.props('frame')()).toBe(31)
  video.currentTime = 3
  video.dispatchEvent(new Event('seeked'))
  await nextTick()
  expect(motion.props('frame')()).toBe(90)
  await present(3.033)
  await present(3.066)
  expect(motion.props('frame')()).toBe(92)
  video.currentTime = video.duration
  video.dispatchEvent(new Event('seeked'))
  await nextTick()
  expect(motion.props('frame')()).toBe(299)
  view.unmount()
  expect(video.cancelVideoFrameCallback).toHaveBeenCalledWith(42)
  draw.mockClear()
  video.dispatchEvent(new Event('seeked'))
  expect(draw).not.toHaveBeenCalled()
})

it('keeps the hidden player ready without drawing it, and catches up on return without a seek', async () => {
  const { view, video, hidden, motion, present, draw } = await overlay()
  await present(1)
  hidden.value = true
  await nextTick()
  expect(motion.props('suspended')).toBe(true)
  draw.mockClear()
  await present(2)
  await present(3)
  expect(draw).not.toHaveBeenCalled()
  expect(motion.props('frame')()).toBe(30)
  motion.vm.$emit('orbitReady', true)
  expect(view.emitted('orbitReady')).toEqual([[true]])
  video.currentTime = 4
  hidden.value = false
  await nextTick()
  expect(motion.props('suspended')).toBe(false)
  expect(motion.props('frame')()).toBe(120)
  expect(draw).toHaveBeenCalled()
  expect(video.currentTime).toBe(4)
  view.unmount()
})

it('keeps every close-up presentation at half rate', async () => {
  const { view, motion, present } = await overlay()
  await present(1)
  await view.setProps({ highlight: { ...shot, impact: 0.2 } })
  await present(1.033)
  expect(motion.props('frame')()).toBe(31)
  await present(1.066)
  expect(motion.props('frame')()).toBe(32)
  view.unmount()
})

it('retains the planned shot through an automatic bandwidth dip but respects explicit data saver', async () => {
  const active = ref(false)
  const mode = ref('auto')
  vi.stubGlobal('useDataSaver', () => ({ active, mode }))
  const { view, motion } = await overlay()
  await view.setProps({ highlight: shot })
  active.value = true
  await nextTick()
  expect(motion.props('highlight')).toEqual(shot)
  mode.value = 'on'
  await nextTick()
  expect(motion.props('highlight')).toBeNull()
  view.unmount()
})

it('shows both contacts without an explicit waiting prop, then expires them independently', async () => {
  vi.useFakeTimers()
  try {
    const analysis = {
      id: 'a',
      tracks: [],
      paths: [],
      contact_events: ['spike', 'block'].map((kind, i) => ({
        key_point_id: 'hit' + i,
        anchor_time_us: String(1000000 + i * 90000),
        anchor_frame_index: String(30 + 3 * i),
        sequence_index: i,
        actors: [],
        ball_event: { kind },
        ball: { frame_pos: { x: 0.5, y: 0.43 } },
      })),
    }
    vi.stubGlobal('useStageReplay', () =>
      ref({ rally: { left_team: { id: 'h' }, right_team: { id: 'a' } }, analysis }),
    )
    const { view, present } = await overlay()
    await present(1)
    expect(view.findAll('stage-call-stub')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(90)
    await present(1.05)
    await present(1.1)
    expect(view.findAll('stage-call-stub').map(el => el.attributes('what'))).toEqual([
      '殺球',
      '攔網',
    ])
    expect(view.findAll('stage-call-stub').every(el => el.attributes('featured') === 'true')).toBe(
      true,
    )
    await vi.advanceTimersByTimeAsync(1270)
    expect(view.findAll('stage-call-stub').map(el => el.attributes('what'))).toEqual(['攔網'])
    await vi.advanceTimersByTimeAsync(100)
    expect(view.findAll('stage-call-stub')).toHaveLength(0)
    view.unmount()
  } finally {
    vi.useRealTimers()
  }
})

it.each(['h', 'a'])('accents a solo spike only when it won the point (winner %s)', async winner => {
  const hit = {
    key_point_id: 's',
    anchor_time_us: '1000000',
    anchor_frame_index: '30',
    sequence_index: 0,
    actors: [{ track_id: 7 }],
    ball_event: { kind: 'spike' },
    ball: { frame_pos: { x: 0.5, y: 0.42 } },
  }
  vi.stubGlobal('useStageReplay', () =>
    ref({
      rally: { left_team: { id: 'h' }, right_team: { id: 'a' } },
      analysis: { id: 'a', tracks: [], paths: [], contact_events: [hit] },
    }),
  )
  const { view, present } = await overlay()
  await view.setProps({
    match: {
      teams: [],
      rallies: [
        {
          id: 'one',
          scoring_team_id: winner,
          submission: { left_team_id: 'h', right_team_id: 'a' },
        },
      ],
    },
    analytics: {
      players: [],
      action_events: [
        {
          ...hit,
          rally_id: 'one',
          action_key: 'spike',
          track_id: 7,
          team_id: 'h',
          wins_rally: true,
        },
      ],
    },
  } as never)
  await present(1)
  expect(view.get('stage-call-stub').attributes('featured')).toBe(String(winner === 'h'))
  view.unmount()
})

it.each([true, false])(
  'shows a set alongside an attack with frame data available: %s',
  async withFrames => {
    if (!withFrames)
      vi.stubGlobal('useAnalysisFrameChunks', () => ({
        manifest: ref(null),
        currentChunk: ref(null),
      }))
    const analysis = {
      id: 'evaluated',
      tracks: [],
      paths: [],
      contact_events: [
        {
          key_point_id: 'first',
          anchor_time_us: '1000000',
          anchor_frame_index: '30',
          sequence_index: 0,
          actors: [],
          ball_event: { kind: 'spike' },
          ball: { frame_pos: { x: 0.53, y: 0.4 } },
        },
        {
          key_point_id: 'second',
          anchor_time_us: '1400000',
          anchor_frame_index: '42',
          sequence_index: 1,
          actors: [{ track_id: 55, action: { label: 'setting' } }],
          ball_event: { kind: 'contact' },
          ball: { frame_pos: { x: 0.37, y: 0.43 } },
        },
      ],
    }
    vi.stubGlobal('useStageReplay', () =>
      ref({ rally: { left_team: { id: 'h' }, right_team: { id: 'a' } }, analysis }),
    )
    const { view, present } = await overlay()
    const shown = () => view.findAll('stage-call-stub').map(el => el.attributes('what'))
    await present(1)
    await present(1.35)
    await present(1.38)
    expect(shown()).toEqual(['殺球'])
    await present(1.39)
    await present(1.4)
    expect(shown()).toEqual(['殺球', '舉球'])
    expect(view.findAll('stage-call-stub').some(el => el.attributes('featured') === 'true')).toBe(
      false,
    )
    view.unmount()
  },
)

it('retires the set before a double contact even when both net hits arrive together', async () => {
  vi.useFakeTimers()
  try {
    const analysis = {
      id: 'quick',
      tracks: [],
      paths: [],
      contact_events: ['set', 'spike', 'block'].map((kind, i) => ({
        key_point_id: String(i),
        anchor_time_us: ['1000000', '1450000', '1490000'][i],
        anchor_frame_index: String([30, 44, 45][i]),
        sequence_index: i,
        actors: [],
        ball_event: { kind },
        ball: { frame_pos: { x: 0.5, y: 0.45 } },
      })),
    }
    vi.stubGlobal('useStageReplay', () =>
      ref({ rally: { left_team: { id: 'h' }, right_team: { id: 'a' } }, analysis }),
    )
    const { view, present } = await overlay()
    const shown = () => view.findAll('stage-call-stub').map(el => el.attributes('what'))
    await present(1)
    expect(shown()).toEqual(['舉球'])
    await vi.advanceTimersByTimeAsync(340)
    expect(shown()).toEqual(['舉球'])
    await vi.advanceTimersByTimeAsync(160)
    await present(1.5)
    await present(1.51)
    expect(shown()).toEqual(['殺球', '攔網'])
    view.unmount()
  } finally {
    vi.useRealTimers()
  }
})

it('restores the serve on late apply and a paused seek without replaying the hit', async () => {
  const analysis = {
    id: 'serve',
    tracks: [],
    paths: [],
    contact_events: [
      {
        key_point_id: 'a',
        anchor_time_us: '866667',
        anchor_frame_index: '52',
        sequence_index: 0,
        actors: [],
        ball_event: { kind: 'serve' },
        ball: { frame_pos: { x: 0.2, y: 0.5 } },
        detection_evidence: { ball_3d: { speed_after_mps: 28.7 } },
      },
    ],
  }
  vi.stubGlobal('useStageReplay', () =>
    ref({ rally: { left_team: { id: 'h' }, right_team: { id: 'a' } }, analysis }),
  )
  const { view, present, pause, video } = await overlay()
  await present(2.2)
  await pause()
  const apply = (speed: boolean) => view.setProps({ layers: { on: true, speed } } as never)
  const read = () => view.findAll('stage-place-stub').some(e => e.attributes('order') === '4')
  expect(read()).toBe(false)
  await apply(true)
  expect(read()).toBe(true)
  expect(view.find('stage-call-stub').exists()).toBe(false)
  await apply(false)
  expect(read()).toBe(false)
  await apply(true)
  video.currentTime = 0
  video.dispatchEvent(new Event('seeked'))
  await nextTick()
  expect(read()).toBe(false)
  view.unmount()
})
