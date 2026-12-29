import { effectScope, ref, type EffectScope } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useTwinWindow } from './useTwinWindow'

const width = ref(1000)
const height = ref(600)
vi.mock('@vueuse/core', () => ({ useElementSize: () => ({ width, height }) }))

let scope: EffectScope
afterEach(() => scope.stop())

function setup() {
  width.value = 1000
  height.value = 600
  scope = effectScope()
  const host = document.createElement('div')
  const handle = document.createElement('button')
  const pip = scope.run(() => useTwinWindow(ref(host)))!
  const box = () => {
    const css = pip.style.value
    return [css.left, css.top, css.width, css.height].map(value => parseFloat(String(value))) as [
      number,
      number,
      number,
      number,
    ]
  }
  function send(type: string, x: number, y: number, id = 1) {
    const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, cancelable: true })
    Object.defineProperty(event, 'pointerId', { value: id })
    window.dispatchEvent(event)
  }
  function begin(resize = false) {
    handle.addEventListener('pointerdown', resize ? pip.startResize : pip.startMove, { once: true })
    const event = new MouseEvent('pointerdown', {
      clientX: 100,
      clientY: 100,
      button: 0,
      cancelable: true,
    })
    Object.defineProperty(event, 'pointerId', { value: 1 })
    handle.dispatchEvent(event)
  }
  return { box, send, begin, reset: pip.reset }
}

describe('floating twin video window', () => {
  it('starts at the top right and fits even when the video shrinks below the preferred minimum', () => {
    const { box } = setup()
    expect(box()).toEqual([650, 10, 340, 191.25])
    width.value = 400
    expect(box()[2]).toBe(215)
    height.value = 90
    expect(box()).toEqual([240, 0, 160, 90])
    width.value = 120
    expect(box()).toEqual([0, 0, 120, 67.5])
    width.value = 1000
    height.value = 600
    expect(box()).toEqual([650, 10, 340, 191.25])
  })
  it('tracks only the initiating pointer, clamps movement and stops on cancel or disposal', () => {
    const { box, begin, send, reset } = setup()
    begin()
    send('pointermove', 0, 0, 2)
    expect(box()[0]).toBe(650)
    send('pointermove', -1000, -1000)
    expect(box().slice(0, 2)).toEqual([10, 10])
    send('pointercancel', 0, 0)
    send('pointermove', 100, 100)
    expect(box().slice(0, 2)).toEqual([10, 10])
    reset()
    begin()
    scope.stop()
    send('pointermove', 0, 0)
    expect(box().slice(0, 2)).toEqual([650, 10])
  })
  it('resizes from either axis at 16:9 without allowing the window outside the host', () => {
    const { box, begin, send } = setup()
    begin(true)
    send('pointermove', 100, 190)
    expect(box()).toEqual([490, 10, 500, 281.25])
    send('pointermove', -1000, 100)
    expect(box()[2]).toBe(215)
    send('pointermove', 1500, 100)
    expect(box()).toEqual([10, 10, 980, 551.25])
    send('pointerup', 1500, 100)
    send('pointermove', 100, 100)
    expect(box()[2]).toBe(980)
  })
})
