import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import type { CoachRally } from '~/lib/coachDomain'
import { STAGE_COVER, type StageTransport } from '~/lib/stageLink'
import StageLive from './StageLive.vue'

const { defineComponent, h, nextTick, ref } = vue

beforeEach(() => {
  for (const name of [
    'computed',
    'inject',
    'onBeforeUnmount',
    'onMounted',
    'reactive',
    'ref',
    'shallowRef',
    'watch',
  ] as const)
    vi.stubGlobal(name, vue[name])
  vi.stubGlobal('useLiveManifest', () => ref(null))
})
afterEach(() => vi.unstubAllGlobals())

/** Like the real one, a player says once that it is ready, and it stays over when it has ended. */
const Clip = defineComponent({
  props: ['url', 'playing', 'early', 'rate', 'overlay'],
  emits: ['ready', 'failed', 'decided', 'over'],
  setup(props, { emit, expose }) {
    const ended = ref(false)
    vue.onMounted(() => emit('ready'))
    expose({
      restart: () => (ended.value = false),
      goOn: () => undefined,
      toggle: () => undefined,
      seek: () => undefined,
      times: () => ({ at: 0, duration: 10, paused: false, ended: ended.value }),
    })
    return () =>
      h('button', {
        'data-url': props.url,
        'data-playing': String(props.playing),
        'data-ended': String(ended.value),
        onClick: () => {
          ended.value = true
          emit('over')
        },
      })
  },
})
/** The last rally of the first set is number 3. */
const rally = (index: number) => ({
  id: `r${index + 1}`,
  display_set_number: index < 3 ? 1 : 2,
  display_ordinal: index < 3 ? index + 1 : index - 2,
  submission: { clip: { id: `c${index + 1}`, status: 'completed' } },
})
function play(count: number, position: number) {
  const doors: (() => void)[] = []
  const view = mount(StageLive as never, {
    props: {
      match: { captures: [], rallies: Array.from({ length: count }, (_, index) => rally(index)) },
      position,
      'onUpdate:position': (value: number) => view.setProps({ position: value } as never),
    } as never,
    global: {
      components: { StageLiveClip: Clip, StageFeed: Clip },
      provide: {
        [STAGE_COVER as symbol]: (_rally: CoachRally, swap: () => void) => {
          doors.push(swap)
          return Promise.resolve()
        },
      },
    },
  })
  const exposed = () =>
    view.vm as unknown as {
      control: (value: { action: 'next' | 'previous' }) => void
      transport: () => StageTransport
    }
  const settle = async () => {
    await nextTick()
    await nextTick()
  }
  const shut = async () => {
    await settle()
    doors.splice(0).forEach(swap => swap())
    await settle()
  }
  return {
    settle,
    shut,
    /** The rally on screen, and whether it plays from its start. */
    seen: () => {
      const { rallyId } = exposed().transport()
      const clip = view.find(`[data-url*="/${rallyId}/"]`)
      return clip.attributes('data-playing') === 'true' && clip.attributes('data-ended') === 'false'
        ? rallyId
        : `${rallyId} stands`
    },
    press: (action: 'next' | 'previous') => exposed().control({ action }),
    end: () => view.find('[data-playing="true"]').trigger('click'),
  }
}

it('shows the rally that was left when the director goes back and on again', async () => {
  const { press, shut, seen } = play(6, 3)
  await shut()
  const shown = [seen()]
  for (const action of ['previous', 'next', 'next', 'previous'] as const) {
    press(action)
    await shut()
    shown.push(seen())
  }
  expect(shown).toEqual(['r4', 'r3', 'r4', 'r5', 'r4'])
})

it('goes round and round in a match of two rallies', async () => {
  const { end, shut, seen } = play(2, 0)
  await shut()
  const shown = [seen()]
  for (let index = 0; index < 4; index += 1) {
    await end()
    await shut()
    shown.push(seen())
  }
  expect(shown).toEqual(['r1', 'r2', 'r1', 'r2', 'r1'])
})

it('starts a rally again that is called back before the doors have closed on it', async () => {
  const { end, press, settle, shut, seen } = play(6, 2)
  await shut()
  await end()
  await settle()
  press('previous')
  await shut()
  expect(seen()).toBe('r3')
})
