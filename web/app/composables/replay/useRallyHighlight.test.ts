import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { POINT_RESULT_MS } from '~/utils/replay/pointPlay'
import { createReplayClock } from '~/utils/replay/replayClock'
import type { MotionFrame, MotionOptions, MotionPerson } from '~/utils/replay/motionLayers'
import type { ReplayTouch } from '~/utils/replay/replayTouches'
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

function setup(scored = false, decided?: () => boolean) {
  const scope = effectScope()
  const run = ref('one')
  const clock = createReplayClock()
  const touches = shallowRef<ReplayTouch[]>([hit(120)])
  const reprise = ref<MotionOptions['reprise']>('orbit'),
    playing = ref(false),
    ended = ref(false)
  const events = new EventTarget()
  const media = {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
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
      eligible: scored ? () => () => true : undefined,
      decided,
      video,
      clock,
      run,
      fps: ref(60),
      touches,
      rate: ref('1.5'),
      playing,
      ended,
      reprise: () => reprise.value,
      finish,
    }),
  )!
  async function advance(seconds: number) {
    media.currentTime = clock.seconds.value = seconds
    clock.frame.value = Math.round(60 * seconds)
    await nextTick()
  }
  return { run, touches, reprise, playing, ended, events, finish, reel, media, advance, scope }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('why a highlight is missing', () => {
  it.each(['slow', 'orbit'] as const)(
    'distinguishes pending, unavailable and incomplete data in %s',
    async mode => {
      const { reel, run, touches, reprise, scope } = setup()
      reprise.value = mode
      expect(reel.repriseNote.value).toBe('動作資料還沒到')
      reel.hasMotion.value = false
      expect(reel.repriseNote.value).toContain('沒有動作資料')
      reel.ready(frames)
      expect(reel.repriseNote.value).toBe('')
      touches.value = [hit(120, 'set')]
      expect(reel.repriseNote.value).toContain('沒有攻擊、攔網或發球')
      touches.value = [{ ...hit(120), trackId: null }]
      expect(reel.repriseNote.value).toBe('')
      expect(reel.available.value).toBe(true)
      reprise.value = 'off'
      expect(reel.repriseNote.value).toBe('')
      run.value = 'next'
      await nextTick()
      reprise.value = mode
      expect(reel.hasMotion.value).toBeUndefined()
      expect(reel.repriseNote.value).toBe('動作資料還沒到')
      scope.stop()
    },
  )
  it('explains a missed automatic replay after late data arrives, keeping manual replay available', async () => {
    const { reel, finish, media, scope } = setup()
    reel.onEnded()
    await nextTick()
    expect(finish).toHaveBeenCalledOnce()
    reel.ready(frames)
    expect(reel.repriseNote.value).toBe('動作資料太晚到')
    expect(reel.available.value).toBe(true)
    expect(media.play).not.toHaveBeenCalled()
    reel.replayHighlight()
    expect(reel.repriseNote.value).toBe('')
    expect(media.play).toHaveBeenCalledOnce()
    scope.stop()
  })
  it('only reports a missing twin where it takes over and keeps the reason until the next pass', async () => {
    const { reel, advance, ended, scope } = setup()
    reel.ready(frames)
    reel.onEnded()
    await advance(1.7)
    expect(reel.repriseNote.value).toBe('')
    await advance(1.84)
    expect(reel.repriseNote.value).toBe('沒有 3D 畫面')
    await advance(4.7)
    expect(ended.value).toBe(true)
    expect(reel.repriseNote.value).toBe('沒有 3D 畫面')
    ended.value = false
    await nextTick()
    expect(reel.repriseNote.value).toBe('')
    scope.stop()
  })
  it('never reports an unavailable orbit during a normal slow or successful 3D replay', async () => {
    vi.useFakeTimers()
    for (const mode of ['slow', 'orbit'] as const) {
      const { reel, reprise, advance, scope } = setup()
      reprise.value = mode
      reel.ready(frames)
      reel.onEnded()
      if (mode === 'orbit') reel.orbitReady(true)
      await advance(2)
      expect(reel.repriseNote.value).toBe('')
      if (mode === 'orbit') {
        reel.orbitReady(false)
        expect(reel.repriseNote.value).toBe('沒有 3D 畫面')
      }
      scope.stop()
    }
  })
})

describe('highlight transport', () => {
  it('finishes normally if motion is absent or automatic replay was switched off', () => {
    for (const disabled of [true, false]) {
      const { reprise, reel, finish, scope } = setup()
      if (disabled) {
        reprise.value = 'off'
        reel.ready(frames)
      }
      reel.onEnded()
      expect(finish).toHaveBeenCalledOnce()
      expect(reel.highlight.value).toBeNull()
      scope.stop()
    }
  })
  it.each([undefined, 'off'] as const)(
    'does not replay or offer a manual highlight in mode %s',
    mode => {
      const { reprise, reel, media, finish, scope } = setup()
      reprise.value = mode
      reel.ready(frames)
      reel.replayHighlight()
      reel.onEnded()
      expect(reel.available.value).toBe(false)
      expect(media.play).not.toHaveBeenCalled()
      expect(media.currentTime).toBe(5)
      expect(finish).toHaveBeenCalledOnce()
      scope.stop()
    },
  )
  it('plays slow motion after the original with the same hold, but never seeks backwards', async () => {
    vi.useFakeTimers()
    const { reprise, reel, media, finish, advance, scope } = setup()
    reprise.value = 'slow'
    reel.ready(frames)
    await advance(2)
    expect(reel.highlight.value).toBeNull()
    expect(media.playbackRate).toBe(1.5)
    reel.onEnded()
    await flushPromises()
    expect(reel.slow.value).toBe(true)
    expect(media.playbackRate).toBe(1)
    await advance(1.75)
    expect(media.playbackRate).toBe(0.4)
    await advance(2.04)
    expect(reel.highlight.value?.impact).toBe(0)
    expect(media.pause).toHaveBeenCalledOnce()
    expect(media.currentTime).toBe(2.04)
    reprise.value = 'orbit'
    vi.advanceTimersByTime(700)
    expect(reel.slow.value).toBe(true)
    expect(reel.highlight.value).toMatchObject({ impact: undefined, struck: true })
    await advance(2.2)
    expect(media.pause).toHaveBeenCalledOnce()
    expect(media.currentTime).toBe(2.2)
    await advance(3)
    expect(media.playbackRate).toBe(1)
    expect(finish).not.toHaveBeenCalled()
    await advance(4.7)
    reel.onEnded()
    expect(finish).toHaveBeenCalledOnce()
    expect(media.playbackRate).toBe(1.5)
    scope.stop()
  })
  it.each([true, false])('switching off exits a paused orbit, automatic=%s', async automatic => {
    vi.useFakeTimers()
    const { reprise, reel, media, finish, advance, scope } = setup()
    media.currentTime = 1
    reel.ready(frames)
    reel.orbitReady(true)
    if (automatic) reel.onEnded()
    else reel.replayHighlight()
    await advance(2)
    reel.toggleImpact()
    reprise.value = 'off'
    await nextTick()
    vi.advanceTimersByTime(2000)
    expect(reel.highlight.value).toBeNull()
    expect(reel.available.value).toBe(false)
    expect(media.playbackRate).toBe(1.5)
    expect(media.play).toHaveBeenCalledOnce()
    expect(finish).toHaveBeenCalledTimes(automatic ? 1 : 0)
    if (!automatic) expect(media.currentTime).toBe(1)
    scope.stop()
  })
  it.each([true, false])('changing the orbit to slow motion respects paused=%s', async paused => {
    vi.useFakeTimers()
    const { reprise, reel, media, finish, advance, scope } = setup()
    reel.ready(frames)
    reel.orbitReady(true)
    reel.onEnded()
    await flushPromises()
    await advance(2)
    if (paused) reel.toggleImpact()
    reprise.value = 'slow'
    await nextTick()
    vi.advanceTimersByTime(2000)
    expect(reel.slow.value).toBe(true)
    expect(reel.highlight.value?.impact).toBe(paused ? 0 : undefined)
    expect(media.paused).toBe(paused)
    expect(media.play).toHaveBeenCalledTimes(paused ? 1 : 2)
    expect(finish).not.toHaveBeenCalled()
    scope.stop()
  })
  it('defers the playlist, pauses its impact orbit on demand, and advances exactly once', async () => {
    vi.useFakeTimers()
    const { reel, media, finish, playing, advance, scope } = setup()
    reel.ready(frames)
    reel.orbitReady(true)
    reel.onEnded()
    await nextTick()
    expect(media.playbackRate).toBe(1)
    expect(media.currentTime).toBeCloseTo(1)
    expect(finish).not.toHaveBeenCalled()
    await advance(2)
    reel.onPause()
    expect(playing.value).toBe(true)
    expect(reel.highlight.value?.impact).toBe(0)
    vi.advanceTimersByTime(300)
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
    await advance(4.7)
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
    expect(reel.repriseNote.value).toContain('無法播放')
    expect(media.playbackRate).toBe(1.5)
    scope.stop()
  })
  it.each(['slow', 'orbit'] as const)(
    'counts a manual %s preview once for this pass, allowing automatic replays on a new pass',
    async mode => {
      const { reel, media, finish, advance, ended, reprise, scope } = setup()
      reprise.value = mode
      media.currentTime = 1
      await media.play()
      reel.ready(frames)
      reel.replayHighlight()
      await advance(4.7)
      await flushPromises()
      expect(media.currentTime).toBe(1)
      expect(media.paused).toBe(false)
      expect(reel.wide.value).toBe(false)
      expect(finish).not.toHaveBeenCalled()
      media.paused = true
      reel.onEnded()
      expect(finish).toHaveBeenCalledOnce()
      expect(reel.highlight.value).toBeNull()
      ended.value = false
      reel.onEnded()
      expect(reel.highlight.value).not.toBeNull()
      scope.stop()
    },
  )
  it('keeps the final wide frame across manual previews without a second playlist advance', async () => {
    const { reel, media, finish, advance, ended, events, scope } = setup()
    reel.ready(frames)
    reel.onEnded()
    await advance(4.7)
    await flushPromises()
    expect(reel.wide.value).toBe(true)
    expect(media.currentTime).toBe(4.7)
    reel.replayHighlight()
    expect(reel.wide.value).toBe(false)
    await advance(1)
    reel.skip()
    expect(media.currentTime).toBe(4.7)
    ended.value = false
    events.dispatchEvent(new Event('seeked'))
    reel.onEnded()
    expect(reel.wide.value).toBe(true)
    expect(finish).toHaveBeenCalledOnce()
    reel.replayHighlight()
    reel.cancel()
    expect(reel.wide.value).toBe(false)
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
  it.each(['pending', 'new run', 'unloaded'])(
    'continues in slow motion when the orbit is unavailable (%s)',
    async reason => {
      const { reel, run, media, advance, scope } = setup()
      if (reason !== 'pending') {
        reel.orbitReady(true)
        if (reason === 'new run') run.value = 'two'
        else reel.ready([])
        await nextTick()
      }
      reel.ready(frames)
      reel.onEnded()
      await flushPromises()
      await advance(1.9)
      expect(reel.slow.value).toBe(true)
      expect(media.pause).not.toHaveBeenCalled()
      expect(media.playbackRate).toBe(0.4)
      reel.orbitReady(true)
      await advance(1.95)
      expect(reel.slow.value).toBe(true)
      scope.stop()
    },
  )
  it.each([true, false])('releases a failed orbit and respects paused=%s', async paused => {
    vi.useFakeTimers()
    const { reel, media, advance, scope } = setup()
    reel.ready(frames)
    reel.orbitReady(true)
    reel.onEnded()
    await flushPromises()
    await advance(2)
    if (paused) reel.toggleImpact()
    reel.orbitReady(false)
    await nextTick()
    vi.advanceTimersByTime(2000)
    expect(reel.slow.value).toBe(true)
    expect(reel.highlight.value?.impact).toBe(paused ? 0 : undefined)
    expect(media.paused).toBe(paused)
    scope.stop()
  })
  it.each(['orbit', 'slow'] as const)(
    'keeps the original paused after a viewer pauses a manual %s replay',
    async mode => {
      vi.useFakeTimers()
      const { reel, media, reprise, advance, scope } = setup()
      media.currentTime = 1
      await media.play()
      reprise.value = mode
      reel.ready(frames)
      reel.orbitReady(true)
      reel.replayHighlight()
      await advance(mode === 'orbit' ? 2 : 1.5)
      if (mode === 'orbit') expect(reel.toggleImpact()).toBe(true)
      else {
        media.pause()
        reel.onPause()
      }
      reprise.value = 'off'
      await nextTick()
      expect(media.currentTime).toBe(1)
      expect(media.paused).toBe(true)
      expect(media.play).toHaveBeenCalledOnce()
      scope.stop()
    },
  )
  it('resumes normal playback when the orbit alone paused the video', async () => {
    vi.useFakeTimers()
    const { reel, media, advance, scope } = setup()
    media.currentTime = 1
    await media.play()
    reel.ready(frames)
    reel.orbitReady(true)
    reel.replayHighlight()
    await advance(2)
    expect(media.paused).toBe(true)
    reel.skip()
    await flushPromises()
    expect(media.paused).toBe(false)
    expect(media.currentTime).toBe(1)
    scope.stop()
  })
  it('restores a finished clip after a manual preview without starting it again', async () => {
    const { reel, media, ended, events, finish, scope } = setup()
    ended.value = true
    media.currentTime = 3.1 // The last automatic replay ended before the original clip.
    reel.ready(frames)
    reel.replayHighlight()
    await flushPromises()
    expect(media.currentTime).toBeLessThan(5)
    reel.skip()
    expect(media.currentTime).toBe(5)
    ended.value = false
    events.dispatchEvent(new Event('seeked'))
    reel.onEnded()
    expect(ended.value).toBe(true)
    expect(media.paused).toBe(true)
    expect(media.play).toHaveBeenCalledOnce()
    expect(finish).not.toHaveBeenCalled()
    scope.stop()
  })
  it.each(['seek', 'run'])(
    'drops a frozen replay on %s without starting the new clip',
    async action => {
      vi.useFakeTimers()
      const { reel, media, run, finish, advance, scope } = setup()
      reel.ready(frames)
      reel.orbitReady(true)
      reel.onEnded()
      await advance(2.1) // A throttled page ran past the contact.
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

it.each([true, false])(
  'keeps the point readable and cancels stale advances on a new run (switch=%s)',
  async switched => {
    vi.useFakeTimers()
    const { reprise, reel, run, advance, finish, scope } = setup(true)
    try {
      reprise.value = 'slow'
      reel.ready(frames)
      reel.onEnded()
      await advance(2)
      vi.advanceTimersByTime(700)
      await advance(4.7)
      // The last picture is seen for a moment before the result covers it.
      expect(reel.resultVisible.value).toBe(false)
      reel.onEnded()
      await vi.advanceTimersByTimeAsync(500)
      expect(reel.resultVisible.value).toBe(true)
      reel.onEnded()
      await vi.advanceTimersByTimeAsync(POINT_RESULT_MS - 100)
      expect(finish).not.toHaveBeenCalled()
      if (switched) run.value = 'two'
      await nextTick()
      await vi.advanceTimersByTimeAsync(500)
      expect(finish).toHaveBeenCalledTimes(switched ? 0 : 1)
      expect(reel.resultVisible.value).toBe(false)
    } finally {
      scope.stop()
      vi.useRealTimers()
    }
  },
)

it('tells who got a point that has no highlight, and only while highlights are on', async () => {
  vi.useFakeTimers()
  const { reel, reprise, ended, finish, scope } = setup(false, () => true)
  reel.onEnded()
  await vi.advanceTimersByTimeAsync(500)
  expect(reel.resultVisible.value).toBe(true)
  expect(finish).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(POINT_RESULT_MS)
  expect(finish).toHaveBeenCalledOnce()
  ended.value = false
  reprise.value = 'off'
  reel.onEnded()
  expect(reel.resultVisible.value).toBe(false)
  expect(finish).toHaveBeenCalledTimes(2)
  scope.stop()
})
