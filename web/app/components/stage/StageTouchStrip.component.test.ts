import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { defineComponent, h, nextTick, shallowReactive } from 'vue'
import { provideStageLayout } from '~/composables/stage/useStageLayout'
import StageTouchStrip from './StageTouchStrip.vue'
import type { HitGroup } from '~/utils/replay/hitColors'

const hit = (id: string, seconds: number, group: HitGroup, landing = false) => ({
  id,
  seconds,
  group,
  landing,
})
const hits = [
  hit('1', 1, 'serve'),
  hit('2', 3, 'set'),
  hit('3', 4, 'attack'),
  hit('4', 4.04, 'block'),
  hit('5', 4.7, 'other', true),
]

it('shows contacts without text, uses the shared colours and follows a seek in either direction', async () => {
  const clock = shallowReactive({ at: 0, duration: 5 })
  const view = mount(StageTouchStrip, { props: { hits, clock } })
  expect(view.text()).toBe('')
  expect(view.findAll('.ahead')).toHaveLength(4)
  expect(view.findAll('path').map(p => p.attributes('fill'))).toEqual([
    'var(--hit-serve)',
    'var(--hit-set)',
    'var(--hit-attack)',
    'var(--hit-block)',
  ])
  const progress = view.findAll('line').at(-1)!
  clock.at = 4.04
  await nextTick()
  expect(view.get('.now path').attributes('fill')).toBe('var(--hit-block)')
  const end = progress.attributes('style')
  clock.at = 4
  await nextTick()
  expect(view.get('.now path').attributes('fill')).toBe('var(--hit-attack)')
  expect(progress.attributes('style')).not.toBe(end)
  clock.at = 6
  await nextTick()
  expect(progress.attributes('style')).toContain('scaleX(1)')
})

it('hides an empty strip and separates simultaneous touches including at clip boundaries', async () => {
  const clock = shallowReactive({ at: 0, duration: Number.NaN })
  const view = mount(StageTouchStrip, {
    props: { hits: [0, 0, 0, 5, 5, 5].map((at, i) => hit(String(i), at, 'block')), clock },
  })
  expect(view.find('svg').exists()).toBe(false)
  clock.duration = 5
  await nextTick()
  const positions = view
    .findAll('path')
    .map(p =>
      Number(p.element.parentElement?.getAttribute('transform')?.match(/translate\((\S+)/)?.[1]),
    )
  expect(positions[0]).toBe(0)
  expect(positions.at(-1)).toBe(818)
  expect(positions.slice(1).every((x, i) => x - positions[i]! >= 24)).toBe(true)
  await view.setProps({ hits: [] })
  expect(view.find('svg').exists()).toBe(false)
})

it('keeps room for the wider team plate when a point unfolds', async () => {
  let block!: ReturnType<typeof provideStageLayout>['block']
  const view = mount(
    defineComponent({
      setup() {
        block = provideStageLayout().block
        return () => h(StageTouchStrip, { hits, clock: { at: 1, duration: 5 } })
      },
    }),
  )
  expect(view.get('svg').attributes('width')).toBe('850')
  block('name-right', { x: 1220, y: 1020, width: 700, height: 60 })
  await nextTick()
  expect(view.get('svg').attributes('width')).toBe('472')
  block('name-right', null)
  await nextTick()
  expect(view.get('svg').attributes('width')).toBe('850')
})
