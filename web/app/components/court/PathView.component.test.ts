import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as drawing from '~/utils/court/ballCourtDrawing'
import CourtFloor from './Floor.vue'
import CourtPathView from './PathView.vue'
import type { ReplayPath } from '~/lib/coach/coachDomain'
import { createReplayClock } from '~/utils/replay/replayClock'
import type { ReplayTouch } from '~/utils/replay/replayTouches'

const paths: ReplayPath[] = [
  {
    id: 'path-1',
    sequence_index: 0,
    start_key_point_id: 'kp-1',
    end_key_point_id: 'kp-2',
    start_frame_index: '301',
    end_frame_index: '419',
    render_state: 'complete',
    is_terminal_segment: false,
    quality_flags: [],
    start_court_positions: [
      {
        track_id: 8,
        basis: 'player_footprint_proxy',
        court_pos: { x: -0.06, y: 0.24 },
        confidence: null,
      },
    ],
    end_court_positions: [
      {
        track_id: 3,
        basis: 'player_footprint_proxy',
        court_pos: { x: 0.72, y: 0.64 },
        confidence: null,
      },
    ],
  },
  {
    id: 'path-2',
    sequence_index: 1,
    start_key_point_id: 'kp-2',
    end_key_point_id: 'kp-3',
    start_frame_index: '419',
    end_frame_index: '480',
    render_state: 'complete',
    is_terminal_segment: true,
    quality_flags: [],
    start_court_positions: [
      {
        track_id: 3,
        basis: 'player_footprint_proxy',
        court_pos: { x: 0.72, y: 0.64 },
        confidence: null,
      },
    ],
    end_court_positions: [
      {
        track_id: null,
        basis: 'terminal_projection',
        court_pos: { x: 1.04, y: 0.79 },
        confidence: null,
      },
    ],
  },
]

const touch = (index: number, frame: number, extra: Partial<ReplayTouch> = {}): ReplayTouch => ({
  id: `kp-${index + 1}`,
  index,
  frame,
  seconds: frame / 60,
  group: 'receive',
  label: '接球',
  result: null,
  landing: false,
  person: null,
  trackId: null,
  side: null,
  ball: null,
  kmh: null,
  ...extra,
})
const touches = [
  touch(0, 301, { group: 'serve', label: '發球', person: { jersey: '8', name: '王小明' } }),
  touch(1, 419),
  touch(2, 480, { group: 'other', label: '落點', landing: true }),
]

function view(frame: number) {
  const clock = createReplayClock()
  clock.frame.value = frame
  return {
    clock,
    wrapper: mount(CourtPathView, {
      props: { clock, paths, touches, leftTeam: 'Iran', rightTeam: 'Taipei' },
      global: {
        components: { CourtFloor },
        stubs: {
          UiTabs: true,
          UiIconButton: {
            props: ['label', 'disabled'],
            template: '<button :aria-label="label" :disabled="disabled"><slot /></button>',
          },
        },
      },
    }),
  }
}

describe('CourtPathView', () => {
  it('draws routes outside the court where they are, on an upright court', () => {
    const { wrapper } = view(301)
    const start = wrapper.find('.court-path__start')
    // x -0.06 lies behind the end line of the left team, which plays at the bottom.
    expect(Number(start.attributes('cy'))).toBeCloseTo(1.06 * 1800)
    expect(Number(start.attributes('cx'))).toBeCloseTo(0.24 * 900)
    expect(wrapper.text()).toContain('Iran')
  })

  it('goes from one touch to the next with the picture and names it', async () => {
    const { wrapper, clock } = view(301)
    expect(wrapper.text()).toContain('發球')
    expect(wrapper.text()).toContain('#8 王小明')
    expect(wrapper.findAll('.court-path')[0]!.classes()).toContain('focused')
    clock.frame.value = 420
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('接球')
    expect(wrapper.text()).toContain('球員未辨識')
    expect(wrapper.findAll('.court-path')[1]!.classes()).toContain('focused')
  })

  it('opens a touch from its route and from the arrows', async () => {
    const { wrapper } = view(301)
    await wrapper.findAll('.court-path')[1]!.trigger('click')
    await wrapper.get('[aria-label="下一球"]').trigger('click')
    expect(wrapper.emitted('pick')?.map(([value]) => (value as ReplayTouch).id)).toEqual([
      'kp-2',
      'kp-2',
    ])
    expect(wrapper.get('[aria-label="上一球"]').attributes('disabled')).toBeDefined()
  })
})

describe('CourtPathView rendering clock', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  it('refreshes the ball between low-rate frames and stops advancing when paused', async () => {
    vi.useFakeTimers()
    vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
    vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(420)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    const draw = vi.spyOn(drawing, 'drawBallCourt').mockImplementation(() => {})
    const video = document.createElement('video')
    const paused = vi.spyOn(video, 'paused', 'get').mockReturnValue(false)
    vi.spyOn(video, 'readyState', 'get').mockReturnValue(4)
    video.playbackRate = 0.25
    const { wrapper, clock } = view(0)
    try {
      await wrapper.setProps({
        video,
        timeline: ['0', '100000', '200000'],
        fps: 10,
        route: { kind: 'space', stops: [], track: null, landing: null },
      })
      video.dispatchEvent(new Event('playing'))
      video.currentTime = 0.02
      vi.advanceTimersByTime(34)
      expect(draw.mock.lastCall?.[1].at).toBeCloseTo(0.02)
      video.currentTime = 0.04
      vi.advanceTimersByTime(34)
      expect(draw.mock.lastCall?.[1].at).toBeCloseTo(0.04)
      expect(clock.frame.value).toBe(0)
      paused.mockReturnValue(true)
      video.dispatchEvent(new Event('pause'))
      vi.advanceTimersByTime(34)
      draw.mockClear()
      vi.advanceTimersByTime(80)
      expect(draw).not.toHaveBeenCalled()
      await wrapper.get('canvas').trigger('keydown', { key: 'ArrowRight' })
      vi.advanceTimersByTime(34)
      expect(draw).toHaveBeenCalledOnce()
      expect(draw.mock.lastCall?.[1].camera.turn).not.toBe(0)
      video.currentTime = clock.seconds.value = 0.14
      clock.frame.value = 1
      video.dispatchEvent(new Event('seeked'))
      await wrapper.vm.$nextTick()
      vi.advanceTimersByTime(34)
      expect(draw.mock.lastCall?.[1].at).toBeCloseTo(0.1)
    } finally {
      wrapper.unmount()
    }
  })
})
