import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { createReplayClock } from '~/utils/replayClock'
import type { MotionFrame, MotionPerson } from '~/utils/motionLayers'
import type { ReplayTouch } from '~/utils/replayTouches'
import { highlightWindow, pickRallyHighlight } from '~/utils/rallyHighlight'
import { useRallyHighlight } from './useRallyHighlight'

const player: MotionPerson = {
  id: 0,
  sourceId: 5,
  box: [2, 3, 7, 10],
  ground: [3, 5, 0],
  xyz: Array.from({ length: 17 }, () => [1, 2, 3]),
  uv: [],
  foot: null,
  height: null,
  airborne: false,
  action: '',
  body: '',
  detail: '',
  skill: '',
  prob: 1,
}
function hit(frame: number, group: ReplayTouch['group'] = 'attack'): ReplayTouch {
  return {
    frame,
    seconds: frame / 60,
    group,
    trackId: 0,
    id: String(frame),
    index: 1,
    label: '',
    person: null,
    landing: false,
    result: null,
    side: null,
    ball: null,
    kmh: null,
  }
}
const frame = (person = player): MotionFrame => ({
  people: [person],
  ball: null,
  phase: null,
  group: null,
})
const frames = Array.from({ length: 300 }, () => frame())
describe('choosing a rally highlight', () => {
  it('prefers the last playable attack to a later block, even for track zero', () => {
    const touches = [hit(40, 'serve'), hit(140), hit(130), hit(150, 'block'), hit(180, 'set')]
    expect(pickRallyHighlight(touches, frames)).toMatchObject(hit(140))
    expect(
      pickRallyHighlight(
        touches.filter(t => t.group !== 'attack'),
        frames,
      ),
    ).toMatchObject(hit(150, 'block'))
  })
  it('does not confuse provider ids for assigned tracks or show an incomplete twin', () => {
    for (const person of [
      { ...player, id: 5, sourceId: 0 },
      { ...player, xyz: null },
      { ...player, xyz: [[1, 2, 3]] },
      { ...player, ground: null },
      { ...player, box: [0, 1, 0, 1] },
    ]) {
      const damaged = frames.slice()
      damaged[120] = frame(person)
      expect(pickRallyHighlight([hit(120)], damaged)).toBeNull()
    }
    expect(pickRallyHighlight([hit(80, 'serve'), hit(298, 'set')], frames)).toMatchObject(
      hit(80, 'serve'),
    )
    expect(pickRallyHighlight([hit(0, 'set'), { ...hit(0), trackId: null }], frames)).toBeNull()
  })
  it('only requires a continuous figure during the approach', () => {
    const damaged = frames.slice()
    damaged[136] = frame({ ...player, xyz: null })
    const selected = pickRallyHighlight([hit(120)], damaged)
    expect(selected?.bounds.end).toBeCloseTo(3.1)
    expect(highlightWindow(2, 5, selected?.bounds).end).toBe(selected?.bounds.end)
    damaged[111] = frame({ ...player, ground: null })
    expect(pickRallyHighlight([hit(120)], damaged)).toBeNull()
    expect(pickRallyHighlight([hit(70), hit(120)], damaged)?.frame).toBe(70)
  })
  it('seeks the resolved frame in the clip timeline even if the event anchor was earlier', () => {
    const times = frames.map((_, index) => String(index * 33333 + 12000))
    const selected = pickRallyHighlight([{ ...hit(120), seconds: 3.9 }], frames, 30, times)
    expect(selected?.seconds).toBeCloseTo(4.01196, 5)
    expect(selected?.bounds.start).toBeCloseTo(2.662, 3)
  })
  it('prefers an attack received on the next contact and never follows through it to the floor', () => {
    const selected = pickRallyHighlight([hit(80), hit(110, 'receive'), hit(180)], frames)
    expect(selected).toMatchObject({ hitFrame: 80, flightEndFrame: 110, landed: false })
    expect(selected?.bounds.end).toBeCloseTo(110 / 60 + 0.1)
    const reel = pickRallyHighlight(
      [hit(80), hit(110, 'receive'), hit(180)],
      frames,
      60,
      undefined,
      h => h.frame === 80,
    )
    expect(reel?.flightEndFrame).toBe(110)
  })
  it('shows an observed descent and at least half a second of film after landing', () => {
    const flight = frames.slice()
    for (let i = 120; i <= 150; i++) flight[i] = { ...frame(), ball: [9, 4, 3.2 - (i - 120) / 10] }
    const selected = pickRallyHighlight([hit(120)], flight)
    expect(selected).toMatchObject({ hitFrame: 120, flightEndFrame: 150, landed: true })
    expect(selected?.bounds.end).toBeGreaterThanOrEqual(3)
    // A genuine touch before the low observation ends this flight instead.
    expect(pickRallyHighlight([hit(120), hit(141, 'block')], flight)).toMatchObject({
      hitFrame: 120,
      flightEndFrame: 141,
      landed: false,
    })
    flight.fill(frame(), 125, 140)
    const missing = pickRallyHighlight([hit(120)], flight)
    expect(missing?.landed).toBeUndefined()
    expect(missing?.flightEndFrame).toBeUndefined()
  })
  it('clips both ends to the rally', () => {
    expect(highlightWindow(0, 7)).toEqual({ start: 0, end: 1.1 })
    expect(highlightWindow(4.1, 5).end).toBe(5)
  })
})

function setup() {
  const scope = effectScope()
  const run = ref('one')
  const clock = createReplayClock()
  const auto = ref(true),
    playing = ref(false),
    ended = ref(false)
  const media = {
    currentTime: 5,
    duration: 5,
    playbackRate: 1.5,
    paused: true,
    seeking: false,
    play: vi.fn(async () => {
      media.paused = false
      playing.value = true
    }),
    pause: vi.fn(() => {
      media.paused = true
    }),
  }
  const video = shallowRef(media as unknown as HTMLVideoElement)
  const finish = vi.fn(() => {
    ended.value = true
    playing.value = false
  })
  const reel = scope.run(() =>
    useRallyHighlight({
      video,
      clock,
      run,
      fps: ref(60),
      touches: shallowRef([hit(120)]),
      rate: ref('1.5'),
      playing,
      ended,
      auto: () => auto.value,
      finish,
    }),
  )!
  async function advance(seconds: number) {
    media.currentTime = clock.seconds.value = seconds
    clock.frame.value = Math.round(60 * seconds)
    await nextTick()
  }
  return { run, auto, playing, finish, reel, media, advance, scope }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('highlight transport', () => {
  it('finishes normally if motion is absent or automatic replay was switched off', () => {
    for (const disabled of [true, false]) {
      const { auto, reel, finish, scope } = setup()
      if (disabled) {
        auto.value = false
        reel.ready(frames)
      }
      reel.onEnded()
      expect(finish).toHaveBeenCalledOnce()
      expect(reel.highlight.value).toBeNull()
      scope.stop()
    }
  })
  it('defers the playlist, pauses its impact orbit on demand, and advances exactly once', async () => {
    vi.useFakeTimers()
    const { reel, media, finish, playing, advance, scope } = setup()
    reel.ready(frames)
    reel.onEnded()
    await nextTick()
    expect(media.playbackRate).toBe(0.4)
    expect(media.currentTime).toBeCloseTo(0.65)
    expect(finish).not.toHaveBeenCalled()
    await advance(2)
    reel.onPause()
    expect(playing.value).toBe(true)
    expect(reel.highlight.value?.progress).toBeCloseTo(0.5)
    vi.advanceTimersByTime(750)
    const frozen = reel.highlight.value?.impact
    expect(frozen).toBeCloseTo(0.5, 1)
    expect(reel.toggleImpact()).toBe(true)
    vi.advanceTimersByTime(1500)
    expect(reel.highlight.value?.impact).toBe(frozen)
    expect(playing.value).toBe(false)
    reel.toggleImpact()
    vi.advanceTimersByTime(800)
    expect(reel.highlight.value?.impact).toBeUndefined()
    expect(media.paused).toBe(false)
    await advance(3.11)
    reel.onEnded()
    expect(finish).toHaveBeenCalledOnce()
    expect(media.playbackRate).toBe(1.5)
    expect(reel.highlight.value).toBeNull()
    scope.stop()
  })
  it('respects a scrub out of the reprise until the rally is played again', async () => {
    const { reel, media, finish, scope } = setup()
    reel.ready(frames)
    reel.onEnded()
    await flushPromises()
    reel.cancel()
    reel.onEnded()
    expect(finish).toHaveBeenCalledOnce()
    expect(media.play).toHaveBeenCalledOnce()
    scope.stop()
  })
  it('skips when play is denied, and restores the original speed', async () => {
    const { reel, media, finish, scope } = setup()
    media.play.mockRejectedValueOnce(new Error('blocked'))
    reel.ready(frames)
    reel.onEnded()
    await flushPromises()
    expect(finish).toHaveBeenCalledOnce()
    expect(media.playbackRate).toBe(1.5)
    scope.stop()
  })
  it('returns a manual reprise to the original cursor without advancing', async () => {
    const { reel, media, finish, scope } = setup()
    media.currentTime = 1
    reel.ready(frames)
    reel.replayHighlight()
    await flushPromises()
    reel.skip()
    expect(media.currentTime).toBe(1)
    expect(media.paused).toBe(true)
    expect(media.playbackRate).toBe(1.5)
    expect(finish).not.toHaveBeenCalled()
    scope.stop()
  })
  it.each(['seek', 'run'])(
    'drops a frozen replay on %s without starting the new clip',
    async action => {
      vi.useFakeTimers()
      const { reel, media, run, finish, advance, scope } = setup()
      reel.ready(frames)
      reel.onEnded()
      await advance(2.04)
      expect(media.currentTime).toBeCloseTo(2 + 0.25 / 60)
      if (action === 'seek') reel.cancel()
      else run.value = 'next'
      await nextTick()
      vi.advanceTimersByTime(2000)
      expect(reel.highlight.value).toBeNull()
      expect(reel.available.value).toBe(action === 'seek')
      expect(media.play).toHaveBeenCalledOnce()
      expect(media.playbackRate).toBe(1.5)
      expect(finish).not.toHaveBeenCalled()
      scope.stop()
    },
  )
})
