import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import type { StagePlayer } from '~/lib/stageLink'
import StageReel from './StageReel.vue'

vi.mock('~/utils/stageHighlights', () => ({
  REEL_LABELS: { spikes: '扣球' },
  stageMoments: () =>
    ['one', 'two'].map(rallyId => ({ rallyId, side: 'home', from: 0, to: 3, at: 2 })),
  stageReel: (moments: unknown[]) => moments,
}))

afterEach(() => vi.unstubAllGlobals())

function mountReel(follower = false) {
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
    setup(_, { expose }) {
      let paused = false
      expose({
        times: () => ({ paused, at: 0, duration: 3 }),
        toggle: () => {
          paused = !paused
        },
      })
      return () => vue.h('video')
    },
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
      follower,
      layers: {},
      colors: {},
      level: 0,
    } as never,
    global: { components: { StageClip: clip, StageCurtain: slot, StagePlace: slot } },
  })
  const player = view.vm as unknown as StagePlayer & { followPart: (part: number) => void }
  return { view, player, clips: () => view.findAllComponents(clip) }
}

it('hides the title only for the on-screen close-up and restores it at the next clip', async () => {
  const { view, clips } = mountReel()
  const [current, waiting] = clips()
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

it('keeps the preview at the cut until the stage changes part, and ignores duplicate reports', async () => {
  const { view, player, clips } = mountReel(true)
  const [current, waiting] = clips()
  waiting!.vm.$emit('state', 'ready')
  current!.vm.$emit('done')
  await vue.nextTick()
  expect(player.transport()).toMatchObject({ part: 0, ended: true, paused: true })
  player.followPart(1)
  await vue.nextTick()
  await vue.nextTick()
  expect(player.transport()).toMatchObject({ part: 1, rallyId: 'two', ended: false, duration: 3 })
  player.followPart(1)
  player.control({ action: 'toggle' })
  expect(player.transport().paused).toBe(true)
  expect(view.emitted('ended')).toBeUndefined()
  player.followPart(0)
  await vue.nextTick()
  clips()[1]!.vm.$emit('state', 'ready')
  await vue.nextTick()
  await vue.nextTick()
  expect(player.transport()).toMatchObject({ part: 0, rallyId: 'one', duration: 3 })
  view.unmount()
})

it('cancels a pending target if the stage goes back before it loads', async () => {
  const { view, player, clips } = mountReel(true)
  player.followPart(-1)
  player.followPart(99)
  player.followPart(1)
  player.followPart(0)
  clips()[1]!.vm.$emit('state', 'ready')
  await vue.nextTick()
  expect(player.transport().part).toBe(0)
  view.unmount()
})

it('keeps one on-air player ref after a manual cut settles and still accepts pause', async () => {
  const { view, player, clips } = mountReel()
  const target = clips()[1]!
  target.vm.$emit('state', 'ready')
  player.control({ action: 'next' })
  await vue.nextTick()
  expect(clips()).toHaveLength(1)
  await vue.nextTick()
  expect(clips()[0]?.vm).toBe(target.vm)
  expect(player.transport()).toMatchObject({ part: 1, duration: 3, paused: false })
  player.control({ action: 'toggle' })
  expect(player.transport().paused).toBe(true)
  view.unmount()
})
