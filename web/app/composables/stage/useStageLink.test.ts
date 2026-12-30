// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import { DEFAULT_LAYERS, stageChannelName } from '~/lib/stage/stageLink'
import { useAiLayers } from '../director/useAiLayers'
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

const rally = { kind: 'rally', rallyId: 'r1' } as const

describe('useStageLink', () => {
  beforeEach(() => {
    vi.stubGlobal('BroadcastChannel', Channel)
    localStorage.clear()
    Channel.open.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('starts at the upper left and respects the director’s saved choice', () => {
    const desk = open('director')
    expect(desk.link.cue.value).toMatchObject({ scorebug: true, corner: 'left' })
    desk.link.send({ ...desk.link.cue.value, scorebug: false, corner: 'right' })
    const stage = open('stage')
    expect(stage.link.cue.value).toMatchObject({ scorebug: false, corner: 'right' })
    stage.view.unmount()
    desk.view.unmount()
  })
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

  it('follows what the big screen shows, which ends a replay by itself', () => {
    const director = open('director')
    const stage = open('stage')
    director.link.send({ ...director.link.cue.value, scene: rally, sceneId: 'a' })
    stage.link.report(rally)
    expect(director.link.air.value).toMatchObject({ scene: rally, sceneId: 'a' })
    stage.link.report({ kind: 'live' })
    expect(director.link.air.value.scene).toEqual({ kind: 'live' })
    expect(director.link.cue.value.scene).toEqual(rally)

    expect(director.link.air.value.done).toBeNull()
    stage.link.report({ kind: 'live' }, rally)
    expect(director.link.air.value.done).toEqual(rally)
    // A reload of either side must not play the replay again.
    stage.view.unmount()
    expect(open('stage').link.cue.value.scene).toEqual({ kind: 'live' })
    director.view.unmount()
    expect(open('director').link.air.value.scene).toEqual({ kind: 'live' })
  })

  it('keeps the newest scene on every desk, so an old one never comes back', () => {
    const first = open('director')
    const second = open('director')
    const stage = open('stage')
    first.link.send({ ...first.link.cue.value, scene: rally, sceneId: 'a' })
    first.link.send({ ...first.link.cue.value, scene: { kind: 'leaders' }, sceneId: 'b' })
    second.link.send({ ...second.link.cue.value, scorebug: false })
    expect(stage.link.cue.value).toMatchObject({ sceneId: 'b', scorebug: false })
    expect(first.link.cue.value.scorebug).toBe(false)

    stage.view.unmount()
    expect(open('stage').link.cue.value).toMatchObject({ sceneId: 'b', scene: { kind: 'leaders' } })
    first.view.unmount()
    second.view.unmount()
  })

  it('lets the big screen be pressed itself, and the desk goes on from there', () => {
    const director = open('director')
    const stage = open('stage')
    const scene = {
      kind: 'player',
      rosterEntryId: 'p',
      balls: { show: 'sets', with: null, set: null, rallyId: null },
    } as const
    stage.link.jump(scene)
    expect(stage.link.cue.value.scene).toEqual(scene)
    expect(director.link.cue.value).toMatchObject({ id: stage.link.cue.value.id, scene })
    director.link.send({ ...director.link.cue.value, scorebug: false })
    expect(stage.link.cue.value).toMatchObject({ scene, scorebug: false })
    stage.view.unmount()
    director.view.unmount()
  })

  it('prepares a scene, also on a big screen that opens later', () => {
    const director = open('director')
    director.link.prepare(rally)
    const stage = open('stage')
    expect(stage.link.prepared.value).toEqual(rally)
    director.link.prepare(null)
    expect(stage.link.prepared.value).toBeNull()
  })

  it('sends a changed AI layer without a new scene', async () => {
    const director = open('director')
    const stage = open('stage')
    await nextTick()
    director.link.send({ ...director.link.cue.value, scene: rally, sceneId: 'a' })
    useAiLayers().apply({ ...DEFAULT_LAYERS, boxes: true })
    await nextTick()
    await nextTick()
    expect(stage.link.layers.value).toMatchObject({ on: true, boxes: true })
    expect(stage.link.cue.value.sceneId).toBe('a')
    stage.view.unmount()
    expect(open('stage').link.layers.value.boxes).toBe(true)
  })

  it('says when a big screen that used to answer does not', () => {
    vi.useFakeTimers()
    const director = open('director')
    const stage = open('stage')
    director.link.send({ ...director.link.cue.value, sceneId: 'a' })
    vi.advanceTimersByTime(600)
    expect(director.link.unanswered.value).toBe(false)
    vi.spyOn(Channel.prototype, 'dispatchEvent').mockReturnValue(true)
    director.link.send({ ...director.link.cue.value, sceneId: 'b' })
    vi.advanceTimersByTime(600)
    expect(director.link.unanswered.value).toBe(true)
    stage.view.unmount()
    vi.useRealTimers()
  })

  it('understands a big screen that is still open on the version before', () => {
    const director = open('director')
    const old = new Channel(stageChannelName('match'))
    old.postMessage({ type: 'hello' })
    director.link.send({ ...director.link.cue.value, scene: rally, sceneId: 'a' })
    old.postMessage({ type: 'alive', showing: '第 1 回合回放' })
    expect(director.link.connected.value).toBe(true)
    expect(director.link.air.value.scene).toEqual(rally)
    expect(director.link.unanswered.value).toBe(false)
  })
})
