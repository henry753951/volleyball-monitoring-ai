import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { motionDefaults, stableBallSample, type MotionFrame } from '~/utils/replay/motionLayers'
import { drawBallCourt } from '~/utils/court/ballCourtDrawing'
import { planHighlight } from '~/utils/replay/highlightScript'
import StageMiniCourt from './StageMiniCourt.vue'

vi.mock('~/utils/court/ballCourtDrawing', () => ({ drawBallCourt: vi.fn() }))

const busy = vi.fn<(probe: () => boolean) => void>()

beforeEach(() => {
  for (const name of [
    'computed',
    'ref',
    'watch',
    'onMounted',
    'onBeforeUnmount',
    'useTemplateRef',
  ] as const)
    vi.stubGlobal(name, vue[name])
  vi.stubGlobal('useStageGate', () => ({ busy }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: vi.fn(),
    setTransform: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function replay(measured = true) {
  return {
    analysis: {
      contact_events: [
        {
          anchor_time_us: '100000',
          actors: [{ court_pos: { x: 0.25, y: 0.5 } }],
          representative_court_positions: [],
        },
      ],
      ball_track: measured
        ? [
            [0, 4, 5, 2],
            [0.1, 5, 5, 2.7],
            [0.2, 6, 5, 2.4],
          ]
        : null,
    },
  } as unknown as CoachRallyReplay
}
const sample: MotionFrame = { ball: [5, 5, 2.7], phase: 'spike', group: null, people: [] }
const options = () => ({
  replay: replay(),
  clock: { at: 0.1 },
  colors: { home: '#333333', away: '#eeeeee' },
  turned: false,
  sample: () => sample,
  settings: { ...motionDefaults, phase: true, ballHeight: true },
  showBall: true,
  corner: 'right' as const,
  edge: 'top' as const,
})

it('ignores a premature dead-ball prediction while keeping the measured height and respecting switches', async () => {
  const view = mount(StageMiniCourt, { props: options() })
  await vue.nextTick()
  expect(view.emitted('ready')?.at(-1)).toEqual([true])
  expect(view.text()).toContain('扣球')
  expect(view.text()).toContain('球高2.7 m')
  await view.setProps({ sample: () => ({ ...sample, ball: null }) })
  expect(view.text()).toBe('扣球')
  await view.setProps({ sample: () => ({ ...sample, phase: 'dead' }) })
  expect(view.text()).toBe('球高2.7 m')
  await view.setProps({ sample: () => sample, settings: motionDefaults })
  expect(view.text()).toBe('')
  await view.setProps({ settings: { ...motionDefaults, info: true }, showBall: false })
  expect(view.text()).toBe('扣球')
  view.unmount()
  expect(view.emitted('ready')?.at(-1)).toEqual([false])
})

it('leaves the fallback HUD available when there is no measured route or the court is not placed', async () => {
  const place = document.createElement('div')
  place.className = 'place'
  place.style.visibility = 'hidden'
  document.body.append(place)
  const view = mount(StageMiniCourt, { attachTo: place, props: options() })
  await vue.nextTick()
  expect(view.emitted('ready')?.at(-1)).toEqual([false])
  place.style.visibility = ''
  await vue.nextTick()
  expect(view.emitted('ready')?.at(-1)).toEqual([true])
  await view.setProps({ replay: replay(false) })
  expect(view.find('canvas').exists()).toBe(false)
  expect(view.emitted('ready')?.at(-1)).toEqual([false])
  view.unmount()
  place.remove()
})

it('keeps one court through the hold and the flight and eases back to the original size', async () => {
  const view = mount(StageMiniCourt, { props: options() })
  await vue.nextTick()
  const court = view.get('canvas').element
  const scale = () =>
    Number((view.get('.picture').element as HTMLElement).style.getPropertyValue('--scale'))
  const base = scale()
  const script = planHighlight({ hit: 2, dead: 3.2, film: 9 })
  const shot = { trackId: 1, hitFrame: 120, script, at: script.decide }
  const drawCount = vi.mocked(drawBallCourt).mock.calls.length
  await view.setProps({ highlight: { ...shot, impact: 0.91 } })
  expect(view.text()).toContain('扣球')
  expect(scale()).toBe(base)
  const sizes: number[] = []
  for (let i = 0; i <= 50; i++) {
    await view.setProps({
      highlight: {
        ...shot,
        struck: true,
        at: script.decide + (i / 50) * (script.end - script.decide),
      },
    })
    sizes.push(scale())
    expect(view.get('canvas').element).toBe(court)
    if (i > 0) expect(Math.abs(sizes[i]! - sizes[i - 1]!)).toBeLessThan(0.025)
  }
  expect(Math.max(...sizes)).toBeCloseTo(base * 1.2, 2)
  expect(sizes.at(-1)).toEqual(base)
  expect(vi.mocked(drawBallCourt).mock.calls.length).toBe(drawCount)
  await view.setProps({ highlight: { ...shot, at: 3, struck: true, slow: true } })
  expect(scale()).toBe(base)
  await view.setProps({ highlight: null })
  expect(view.text()).toContain('球高')
  view.unmount()
})

it('releases the gate at the end of a short clip even if the rally track continues', async () => {
  const view = mount(StageMiniCourt, { props: options() })
  await vue.nextTick()
  const waiting = busy.mock.lastCall![0]
  expect(waiting()).toBe(true)
  await view.setProps({ over: true })
  expect(waiting()).toBe(false)
  expect(view.find('canvas').exists()).toBe(true)
  expect(view.text()).toBe('死球')
  view.unmount()
})

it('keeps public ball status under the court through replay and removes it with its switch', async () => {
  const sequence = Array.from({ length: 11 }, (_, i) => ({
    ...sample,
    phase: i === 5 ? 'dead' : 'serve',
  }))
  const view = mount(StageMiniCourt, {
    props: {
      ...options(),
      settings: { ...motionDefaults, lift: true, phase: true },
      sample: () => stableBallSample(sequence, 5),
    },
  })
  await vue.nextTick()
  expect(view.text()).toBe('發球')
  await view.setProps({ sample: () => ({ ...sample, phase: null }) })
  expect(view.text()).toBe('飛行中')
  await view.setProps({ over: true })
  expect(view.text()).toBe('死球')
  await view.setProps({ settings: { ...motionDefaults, lift: true } })
  expect(view.text()).toBe('')
  view.unmount()
})

it('holds a floor mark with the score, but never borrows one from beyond a short cut', async () => {
  const film = replay()
  film.analysis!.ball_track = [
    [0.1, 5, 4.5, 3],
    [0.2, 6, 4.5, 2.5],
    [0.3, 7, 4.5, 1.7],
    [0.4, 8, 4.5, 0.9],
    [0.5, 9, 4.5, 0.18],
  ]
  const view = mount(StageMiniCourt, { props: { ...options(), replay: film, over: true } })
  await vue.nextTick()
  expect(view.text()).toBe('死球')
  await view.setProps({ clock: { at: 0.48 } })
  expect(view.text()).toBe('落地')
  await view.setProps({ clock: { at: 0.9 } })
  expect(view.text()).toBe('落地')
  await view.setProps({ over: false, clock: { at: 0.3 } })
  expect(view.text()).toContain('扣球')
  view.unmount()
})
