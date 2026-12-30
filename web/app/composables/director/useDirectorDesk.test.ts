// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, shallowRef } from 'vue'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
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

function openDesk(match?: () => CoachMatchState['match'] | null) {
  let desk!: ReturnType<typeof useDirectorDesk>
  const view = mount(
    defineComponent({
      setup() {
        desk = useDirectorDesk('match', match)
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
  it('calls off a rally that still loads when the live picture is taken again', () => {
    const desk = openDesk()
    desk.rehearsed.value = { kind: 'live' }
    desk.take(rally)
    Channel.sent = []
    desk.take({ kind: 'live' })
    expect(Channel.sent).toMatchObject([{ type: 'cue', cue: { scene: { kind: 'live' } } }])
    // Nothing waits any more, so the same button starts the picture over.
    const control = vi.fn()
    desk.rehearsal.value = { control }
    Channel.sent = []
    desk.take({ kind: 'live' })
    expect(Channel.sent).toEqual([])
    expect(control).toHaveBeenCalledWith({ action: 'again' })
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
    await Promise.resolve()
    unmount()
    const again = openDesk()
    expect(again.next.value).toEqual(rally)
  })
})

describe('the look of the rallies', () => {
  const onAir = () => ({
    layers: JSON.parse(localStorage.getItem('vollyai-stage-layers') ?? '{}'),
    motion: JSON.parse(localStorage.getItem('volley-motion-v1-stage') ?? '{}'),
  })
  const sent = () => Channel.sent.filter(message => message.type !== 'ask')

  it('changes the preview and leaves the big screen alone until it is applied', async () => {
    const desk = openDesk()
    await nextTick()
    const before = onAir()
    Channel.sent = []
    desk.look.pick('技術')
    await nextTick()
    expect(desk.look.look.value.motion).toMatchObject({ skeleton: true, everyone: true })
    expect(desk.look.pending.value).toBe(true)
    expect(onAir()).toEqual(before)
    expect(desk.link.layers.value.speed).toBe(true)
    expect(sent()).toEqual([])

    desk.look.apply()
    await nextTick()
    await nextTick()
    expect(desk.look.pending.value).toBe(false)
    expect(onAir().motion).toMatchObject({ skeleton: true, everyone: true, rate: 0.25 })
    expect(sent()).toMatchObject([{ type: 'layers', layers: { speed: true, lines: true } }])
  })
  it('goes on air with the preview, not with another scene', async () => {
    const desk = openDesk()
    desk.choose(rally)
    desk.look.pick('教練')
    desk.take({ kind: 'live' })
    await nextTick()
    expect(desk.look.pending.value).toBe(true)
    expect(onAir().motion.skeleton).toBe(false)
    desk.take()
    await nextTick()
    expect(desk.look.pending.value).toBe(false)
    expect(onAir().motion.skeleton).toBe(true)
  })
})

describe('what follows a replay', () => {
  it('is remembered for the next match', () => {
    const desk = openDesk()
    desk.setPlayback({ after: 'next' })
    unmount()
    localStorage.removeItem('vollyai-stage:match')
    expect(openDesk().link.cue.value.playback.after).toBe('next')
  })
})

describe('useDirectorKeys', () => {
  function openKeys(html: string) {
    const keys = {
      take: vi.fn(),
      live: vi.fn(),
      board: vi.fn(),
      layer: vi.fn(),
      scenario: vi.fn(),
      applyLook: vi.fn(),
      undoLook: vi.fn(),
      set: vi.fn(),
      rally: vi.fn(() => true),
      latest: vi.fn(),
      toggle: vi.fn(),
      restart: vi.fn(),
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

  it('uses zero for the tenth board without changing the first nine shortcuts', () => {
    const { keys, press } = openKeys('<p></p>')
    press('1')
    press('9')
    press('0')
    expect(keys.board.mock.calls).toEqual([[0], [8], [9]])
    expect(keys.take).not.toHaveBeenCalled()
  })
  it('chooses, applies and takes back a scenario', () => {
    const { keys, press } = openKeys('<p></p>')
    for (const key of ['q', 'w', 'e', 't', 's', 'z']) press(key)
    expect(keys.scenario.mock.calls).toEqual([[0], [1], [2], [3]])
    expect(keys.applyLook).toHaveBeenCalledOnce()
    expect(keys.undoLook).toHaveBeenCalledOnce()
    expect(keys.layer).not.toHaveBeenCalled()
  })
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
  it('stops and restarts what is on air', () => {
    const { keys, press } = openKeys('<p></p>')
    press(' ')
    press('r')
    expect(keys.toggle).toHaveBeenCalledOnce()
    expect(keys.restart).toHaveBeenCalledOnce()
    expect(keys.take).not.toHaveBeenCalled()
  })
  it('gives the space bar back to the desk after a press with the mouse', () => {
    const { keys, press } = openKeys('<button>從頭播</button>')
    press(' ')
    expect(keys.toggle).not.toHaveBeenCalled()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    press(' ')
    expect(keys.toggle).toHaveBeenCalledOnce()
    press('Tab')
    press(' ')
    expect(keys.toggle).toHaveBeenCalledOnce()
  })
  it('stops the clip while its line has the focus', () => {
    const { keys, press } = openKeys('<input type="range">')
    press(' ')
    expect(keys.toggle).toHaveBeenCalledOnce()
  })
  it('does not go back to the match with the Escape that closes a menu', () => {
    const { keys } = openKeys('<div role="dialog"></div>')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(keys.live).not.toHaveBeenCalled()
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

function matchWith(...ids: string[]) {
  return {
    rallies: ids.map((id, index) => ({
      id,
      display_set_number: index + 1,
      display_ordinal: 1,
      submission: { clip: { status: 'completed' } },
    })),
  } as unknown as CoachMatchState['match']
}

describe('advance preparation on the director desk', () => {
  const two = { kind: 'rally', rallyId: 'two' } as const
  const three = { kind: 'rally', rallyId: 'three' } as const
  it('prepares the following playable rally as soon as the first goes on air, never takes it', async () => {
    const desk = openDesk(() => matchWith('r1', 'two', 'three'))
    desk.setPlayback({ after: 'next' })
    desk.choose(rally)
    desk.take()
    Channel.sent = []
    desk.rehearsed.value = rally
    await nextTick()
    expect(desk.next.value).toEqual(two)
    expect(desk.autoQueued.value).toBe(true)
    expect(Channel.sent).toMatchObject([{ type: 'prepare', scene: two }])
    vi.advanceTimersByTime(300)
    expect(Channel.sent).toHaveLength(1)
    desk.rehearsed.value = two
    await nextTick()
    expect(desk.next.value).toEqual(three)
    expect(Channel.sent.at(-1)).toMatchObject({ type: 'prepare', scene: three })
    desk.rehearsed.value = three
    await nextTick()
    expect(desk.next.value).toEqual(three)
    expect(desk.autoQueued.value).toBe(false)
  })
  it('picks up new footage without replacing a manual choice or a pending take', async () => {
    const match = shallowRef(matchWith('r1'))
    const desk = openDesk(() => match.value)
    desk.choose(rally)
    desk.take()
    desk.rehearsed.value = rally
    await nextTick()
    desk.setPlayback({ after: 'next' })
    match.value = matchWith('r1', 'two')
    await nextTick()
    expect(desk.next.value).toEqual(two)
    desk.choose({ kind: 'sets' })
    match.value = matchWith('r1', 'two', 'three')
    desk.rehearsed.value = two
    await nextTick()
    expect(desk.next.value).toEqual({ kind: 'sets' })
    expect(desk.autoQueued.value).toBe(false)
    desk.take()
    match.value = matchWith('r1', 'two', 'three', 'four')
    await nextTick()
    expect(desk.next.value).toEqual({ kind: 'sets' })
  })
  it('does not queue rallies while looping or while the programme runs by itself', async () => {
    const desk = openDesk(() => matchWith('r1', 'two'))
    desk.take({ kind: 'auto' })
    expect(desk.link.cue.value.automatic).toBe(true)
    desk.setPlayback({ after: 'next' })
    desk.rehearsed.value = rally
    await nextTick()
    expect(desk.next.value).toEqual({ kind: 'card' })
    desk.take({ kind: 'live' })
    expect(desk.link.cue.value.automatic).toBe(false)
    desk.setPlayback({ after: 'repeat' })
    desk.choose(two)
    desk.take()
    desk.rehearsed.value = two
    await nextTick()
    expect(desk.autoQueued.value).toBe(false)
  })
})
