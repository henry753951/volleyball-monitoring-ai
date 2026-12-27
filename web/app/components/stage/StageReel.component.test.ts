import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import StageReel from './StageReel.vue'

vi.mock('~/utils/stageHighlights', () => ({
  REEL_LABELS: { spikes: '扣球' },
  stageMoments: () =>
    ['one', 'two'].map(rallyId => ({ rallyId, side: 'home', from: 0, to: 3, at: 2 })),
  stageReel: (moments: unknown[]) => moments,
}))

afterEach(() => vi.unstubAllGlobals())

it('hides the title only for the on-screen close-up and restores it at the next clip', async () => {
  for (const key of [
    'computed',
    'inject',
    'nextTick',
    'onBeforeUnmount',
    'onMounted',
    'reactive',
    'ref',
    'watch',
  ] as const)
    vi.stubGlobal(key, vue[key])
  vi.stubGlobal('prefetchClips', vi.fn())
  const slot = vue.defineComponent({
    setup(_, { expose, slots }) {
      expose({ set: vi.fn() })
      return () => vue.h('div', slots.default?.())
    },
  })
  const clip = vue.defineComponent({
    emits: ['closeUp', 'state', 'done'],
    setup: () => () => vue.h('video'),
  })
  const view = mount(StageReel as never, {
    props: {
      match: {
        teams: [{ name: 'A' }],
        rallies: ['one', 'two'].map(id => ({ id, submission: { clip: { id } } })),
      },
      analytics: {},
      scene: { kind: 'reel', reel: 'spikes', setNumber: null },
      playing: true,
      layers: {},
      colors: {},
      level: 0,
    } as never,
    global: { components: { StageClip: clip, StageCurtain: slot, StagePlace: slot } },
  })
  const [current, waiting] = view.findAllComponents(clip)
  waiting!.vm.$emit('state', 'ready')
  waiting!.vm.$emit('closeUp', true)
  await vue.nextTick()
  expect(view.find('.reel__title').exists()).toBe(true)
  expect(view.emitted('closeUp')).toBeUndefined()
  current!.vm.$emit('closeUp', true)
  waiting!.vm.$emit('closeUp', false)
  await vue.nextTick()
  expect(view.find('.reel__title').exists()).toBe(false)
  expect(view.find('.reel__shade').exists()).toBe(false)
  current!.vm.$emit('done')
  await vue.nextTick()
  expect(view.find('.reel__title').exists()).toBe(true)
  expect(view.emitted('closeUp')).toEqual([[true], [false]])
  view.unmount()
})
