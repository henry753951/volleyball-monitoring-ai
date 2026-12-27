import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { motionDefaults } from '~/utils/motionLayers'
import { directorHighlight } from '~/utils/directorPlayback'
import DirectorPlaybackModes from './DirectorPlaybackModes.vue'
import UiSwitch from '../ui/Switch.vue'

afterEach(() => vi.unstubAllGlobals())

it('keeps the first view independent of the extra shot and its speed', async () => {
  const opts = ref({ ...motionDefaults })
  const on = ref(false)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useAiLayers', () => ({ on }))
  vi.stubGlobal('useMotionSettings', () => opts)
  const view = mount(DirectorPlaybackModes, { global: { components: { UiSwitch } } })
  expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('false')
  await view.get('[role="switch"]').trigger('click')
  expect(on.value).toBe(true)
  expect(opts.value.autoHighlight).toBe(true)
  const choose = (text: string) =>
    view
      .findAll('button')
      .find(b => b.text() === text)!
      .trigger('click')
  await choose('跟拍')
  await choose('0.25×')
  expect(opts.value).toMatchObject({ view: 'follow', rate: 0.25, autoHighlight: true })
  await view.get('[role="switch"]').trigger('click')
  expect(view.find('[aria-label="第二次播放速度"]').exists()).toBe(false)
  await choose('虛擬球員')
  expect(opts.value).toMatchObject({ view: 'figure', rate: 0.25, autoHighlight: false })
  await choose('原片')
  expect(opts.value.view).toBe('video')
  view.unmount()
})

it('distinguishes incomplete analysis and disabled highlights without promising an orbit', () => {
  const scene = { kind: 'rally', rallyId: 'one' } as const
  const summary = (analysis: string, on = true, auto = true, saving = false) =>
    directorHighlight(scene, on, auto, analysis, saving)
  expect(summary('completed')?.note).toContain('播出時')
  expect(summary('completed', false)?.label).toBe('關閉')
  expect(summary('completed', true, false)?.label).toBe('關閉')
  expect(summary('completed', true, true, true)?.label).toBe('略過')
  expect(summary('running')?.label).toBe('待分析')
  expect(summary('failed')?.label).toBe('無分析')
  expect(directorHighlight({ kind: 'live' }, true, true, undefined, false)).toBeNull()
  expect(
    directorHighlight(
      { kind: 'reel', reel: 'long', setNumber: null, rosterEntryId: null },
      true,
      true,
      undefined,
      false,
    )?.note,
  ).toContain('逐球')
})
