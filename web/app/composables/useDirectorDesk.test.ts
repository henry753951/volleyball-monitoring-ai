// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useDirectorDesk, useDirectorKeys, type DirectorKeys } from './useDirectorDesk'

class Channel extends EventTarget {
  static sent: { type: string }[] = []
  postMessage(message: { type: string }) {
    Channel.sent.push(message)
  }
  close() {}
}
const rally = { kind: 'rally', rallyId: 'r1' } as const
let unmount: () => void = () => undefined

function openDesk() {
  let desk!: ReturnType<typeof useDirectorDesk>
  const view = mount(
    defineComponent({
      setup() {
        desk = useDirectorDesk('match')
        return () => null
      },
    }),
  )
  unmount = () => view.unmount()
  return desk
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('BroadcastChannel', Channel)
  Channel.sent = []
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useDirectorDesk', () => {
  it('prepares on the first press and goes on air on the second', () => {
    const desk = openDesk()
    desk.pick(rally)
    expect(desk.next.value).toEqual(rally)
    vi.advanceTimersByTime(1_000)
    expect(Channel.sent.at(-1)).toMatchObject({ type: 'prepare', scene: rally })
    desk.pick(rally)
    expect(Channel.sent.at(-1)).toMatchObject({ type: 'cue', cue: { scene: rally } })
  })
  it('does not go on air on a double click', () => {
    const desk = openDesk()
    desk.pick(rally)
    vi.advanceTimersByTime(200)
    desk.pick(rally)
    expect(Channel.sent.some(message => message.type === 'cue')).toBe(false)
  })
  it('loads only the rally where the arrow keys stop', () => {
    const desk = openDesk()
    vi.advanceTimersByTime(500)
    Channel.sent = []
    for (const rallyId of ['a', 'b', 'c']) desk.choose({ kind: 'rally', rallyId })
    vi.advanceTimersByTime(500)
    expect(Channel.sent).toMatchObject([{ type: 'prepare', scene: { rallyId: 'c' } }])
  })
  it('keeps what was next after a reload', async () => {
    const desk = openDesk()
    desk.choose(rally)
    desk.tab.value = 'rallies'
    await Promise.resolve()
    unmount()
    const again = openDesk()
    expect(again.next.value).toEqual(rally)
    expect(again.tab.value).toBe('rallies')
  })
})

describe('useDirectorKeys', () => {
  function openKeys(html: string) {
    const keys = {
      take: vi.fn(),
      live: vi.fn(),
      board: vi.fn(),
      layer: vi.fn(),
      set: vi.fn(),
      rally: vi.fn(() => true),
      latest: vi.fn(),
      help: vi.fn(),
      close: vi.fn(() => false),
    } satisfies DirectorKeys
    const view = mount(
      defineComponent({
        setup() {
          useDirectorKeys(keys)
          return () => null
        },
      }),
    )
    const box = document.createElement('div')
    box.innerHTML = html
    document.body.append(box)
    unmount = () => {
      view.unmount()
      box.remove()
    }
    const press = (key: string, init: KeyboardEventInit = {}) =>
      box.firstElementChild!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
      )
    return { keys, press }
  }

  it('takes with Enter while a tab has the focus, and does not press the tab too', () => {
    const { keys, press } = openKeys('<button role="tab">回合</button>')
    expect(press('Enter')).toBe(false)
    expect(keys.take).toHaveBeenCalledOnce()
  })
  it('leaves fields, menus, held keys and browser shortcuts alone', () => {
    const field = openKeys('<input type="color">')
    field.press('Enter')
    expect(field.keys.take).not.toHaveBeenCalled()
    unmount()
    const menu = openKeys('<div role="dialog"></div>')
    menu.press('Escape')
    expect(menu.keys.live).not.toHaveBeenCalled()
    unmount()
    const page = openKeys('<p></p>')
    page.press('Enter', { repeat: true })
    page.press('a', { metaKey: true })
    expect(page.keys.take).not.toHaveBeenCalled()
    expect(page.keys.layer).not.toHaveBeenCalled()
  })
  it('switches the layers', () => {
    const { keys, press } = openKeys('<p></p>')
    for (const key of ['a', 'B', 'p', 'n']) press(key)
    expect(keys.layer.mock.calls.flat()).toEqual(['on', 'ball', 'boxes', 'names'])
  })
  it('closes what is open before it goes back to the match', () => {
    const { keys, press } = openKeys('<p></p>')
    keys.close.mockReturnValueOnce(true)
    press('Escape')
    expect(keys.live).not.toHaveBeenCalled()
    press('Escape')
    expect(keys.live).toHaveBeenCalledOnce()
  })
})
