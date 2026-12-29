import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import type { Placed } from '~/utils/stage/stageLayout'
import StagePlace from './StagePlace.vue'
import StageCall from './StageCall.vue'
import StageSpeed from './StageSpeed.vue'

const placed = vue.shallowRef(new Map<string, Placed>())
const frames = new Map<number, FrameRequestCallback>()
let ticket = 0
const right = { x: 1344, y: 44, width: 528, height: 311, scale: 1 }

beforeEach(() => {
  placed.value = new Map()
  frames.clear()
  for (const name of ['computed', 'ref', 'watch', 'shallowRef', 'useTemplateRef'] as const)
    vi.stubGlobal(name, vue[name])
  vi.stubGlobal('useId', () => 'mini')
  vi.stubGlobal('useStageLayout', () => ({ layout: { placed }, part: vi.fn() }))
  vi.stubGlobal('useStageSize', vi.fn())
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++ticket, callback)
    return ticket
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
})
afterEach(() => vi.unstubAllGlobals())

async function paint() {
  const tasks = [...frames.values()]
  frames.clear()
  tasks.forEach(callback => callback(0))
  await vue.nextTick()
}

it('paints in the measured corner before enabling movement, including after hiding', async () => {
  const view = mount(StagePlace, { props: { places: ['top-right'], order: 3 } })
  const root = view.element as HTMLElement
  expect(root.style.visibility).toBe('hidden')
  placed.value = new Map([['mini', right]])
  await vue.nextTick()
  expect(root.style.transform).toBe('translate(1344px, 44px) scale(1)')
  expect(view.classes()).not.toContain('stands')
  await paint()
  expect(view.classes()).not.toContain('stands')
  await paint()
  expect(view.classes()).toContain('stands')
  placed.value = new Map([['mini', { ...right, y: 230 }]])
  await vue.nextTick()
  expect(view.classes()).toContain('stands')
  placed.value = new Map()
  await vue.nextTick()
  expect(view.classes()).not.toContain('stands')
  placed.value = new Map([['mini', right]])
  await vue.nextTick()
  await paint()
  placed.value = new Map()
  await vue.nextTick()
  expect(frames.size).toBe(0)
  await paint()
  expect(view.classes()).not.toContain('stands')
  view.unmount()
})
it('does not leave a pending movement when a pre-placed title unmounts', async () => {
  placed.value = new Map([['mini', right]])
  const view = mount(StagePlace, { props: { places: ['bottom-right'], order: 4 } })
  await paint()
  expect(frames.size).toBe(1)
  view.unmount()
  expect(frames.size).toBe(0)
})
it('keeps a long call in the measured space and reserves speed width before counting', () => {
  const global = { stubs: { BitsCountUp: true } }
  const info = { what: '發球', who: 'A very long player name', side: 'home' as const, kmh: 105 }
  const call = mount(StageCall, {
    props: {
      ...info,
      hard: false,
      at: { x: 700, y: 700 },
      place: { x: 800, y: 540, width: 422, height: 74 },
    },
    global,
  })
  const box = call.get('.call__block').element as HTMLElement
  expect(box.style.width).toBe('422px')
  expect(box.style.height).toBe('74px')
  expect(box.style.left).toBe('800px')
  expect(box.style.top).toBe('540px')
  const speed = mount(StageSpeed, { props: { ...info, right: true }, global })
  expect((speed.get('strong').element as HTMLElement).style.minWidth).toBe('3ch')
  call.unmount()
  speed.unmount()
})
