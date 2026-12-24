// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, onMounted, onUnmounted, readonly, ref, shallowRef } from 'vue'
import { useStageLink } from './useStageLink'

/** Copies messages like the real channel does, and refuses what cannot be copied. */
class Channel extends EventTarget {
  static open = new Set<Channel>()
  constructor(readonly name: string) {
    super()
    Channel.open.add(this)
  }
  postMessage(message: unknown) {
    const data = structuredClone(message)
    for (const other of Channel.open)
      if (other !== this && other.name === this.name)
        other.dispatchEvent(new MessageEvent('message', { data }))
  }
  close() {
    Channel.open.delete(this)
  }
}

function open(role: 'director' | 'stage') {
  let link!: ReturnType<typeof useStageLink>
  const view = mount(
    defineComponent({
      setup() {
        link = useStageLink('match', role)
        return () => null
      },
    }),
  )
  return { link, view }
}

describe('useStageLink', () => {
  beforeEach(() => {
    vi.stubGlobal('BroadcastChannel', Channel)
    for (const [name, value] of Object.entries({
      computed,
      onMounted,
      onUnmounted,
      readonly,
      ref,
      shallowRef,
    }))
      vi.stubGlobal(name, value)
    localStorage.clear()
    Channel.open.clear()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('carries every cue the director builds from the last one', () => {
    const director = open('director')
    const stage = open('stage')
    const scene = { kind: 'reel', reel: 'best', setNumber: 1, rosterEntryId: null } as const
    director.link.send({ ...director.link.cue.value, scene, sceneId: 'a' })
    expect(stage.link.cue.value).toMatchObject({ scene, sceneId: 'a' })

    const { cue } = director.link
    director.link.send({ ...cue.value, colors: { ...cue.value.colors, home: '#112233' } })
    expect(stage.link.cue.value.colors.home).toBe('#112233')
    expect(stage.link.cue.value.sceneId).toBe('a')

    stage.view.unmount()
    expect(open('stage').link.cue.value.colors.home).toBe('#112233')
    director.view.unmount()
  })
})
