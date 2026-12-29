import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import type { StagePlayer } from '~/lib/stage/stageLink'
import StageReel from './StageReel.vue'

vi.mock('~/utils/stage/stageHighlights', () => ({
  REEL_LABELS: { spikes: '扣球', sideout: '接發一攻' },
  stageMoments: () =>
    ['one', 'two'].map(rallyId => ({
      rallyId,
      kind: 'spike',
      side: 'home',
      from: 0,
      to: 3,
      at: 2,
    })),
  stageReel: (moments: unknown[]) => moments,
}))

afterEach(() => vi.unstubAllGlobals())

function mountReel(follower = false, reel = 'spikes') {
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
        seek: vi.fn(),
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
      scene: { kind: 'reel', reel, setNumber: null, rosterEntryId: null },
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

it('keeps the title in its layout slot and fades only for the on-screen close-up', async () => {
  const { view, clips } = mountReel()
  const [current, waiting] = clips()
  waiting!.vm.$emit('state', 'ready')
  waiting!.vm.$emit('closeUp', true)
  await vue.nextTick()
  const title = view.get('.reel__title').element
  expect(view.classes()).not.toContain('in-close-up')
  expect(view.emitted('closeUp')).toBeUndefined()
  current!.vm.$emit('closeUp', true)
  waiting!.vm.$emit('closeUp', false)
  await vue.nextTick()
  expect(view.get('.reel__title').element).toBe(title)
  expect(view.classes()).toContain('in-close-up')
  current!.vm.$emit('done')
  await vue.nextTick()
  expect(view.get('.reel__title').element).toBe(title)
  expect(view.classes()).not.toContain('in-close-up')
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

it('lets a director scrub back while waiting for the next item without an unexpected cut', async () => {
  const { view, player, clips } = mountReel()
  const [current, waiting] = clips()
  current!.vm.$emit('done')
  player.control({ action: 'seek', at: 1 })
  waiting!.vm.$emit('state', 'ready')
  await vue.nextTick()
  expect(player.transport()).toMatchObject({ part: 0, ended: false })
  current!.vm.$emit('done')
  await vue.nextTick()
  expect(player.transport().part).toBe(1)
  view.unmount()
})

it('plays the full first pass before the optional scoring close-up', () => {
  const { view, clips } = mountReel(false, 'sideout')
  const first = clips()[0]!.vm.$attrs
  expect(view.get('.reel__title').text()).toBe('接發一攻')
  expect(first.hit).toBeUndefined()
  expect(first['decided-at']).toBe(2)
  expect(first.overlay).toMatchObject({ only: null, quiet: false })
  view.unmount()
})

it('goes on when a clip that was asked for cannot be read and the one on screen has ended', async () => {
  vi.useFakeTimers()
  const { view, player, clips } = mountReel()
  player.control({ action: 'next' })
  await vue.nextTick()
  clips()[0]!.vm.$emit('done')
  await vue.nextTick()
  expect(view.emitted('ended')).toBeUndefined()
  clips()[1]!.vm.$emit('state', 'failed')
  await vue.nextTick()
  // Nothing else is there to be shown: the reel is over instead of standing on its last picture.
  vi.advanceTimersByTime(15_000)
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
  vi.useRealTimers()
})

it('does not wait for ever for a clip that was asked for', async () => {
  vi.useFakeTimers()
  const { view, player, clips } = mountReel()
  player.control({ action: 'next' })
  await vue.nextTick()
  clips()[0]!.vm.$emit('done')
  vi.advanceTimersByTime(15_000)
  expect(view.emitted('ended')).toHaveLength(1)
  view.unmount()
  vi.useRealTimers()
})
