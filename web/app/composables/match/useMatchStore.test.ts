import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { useCoachAnalytics } from '../coach/useCoachAnalytics'
import { useCoachMatchState } from '../coach/useCoachMatchState'
import {
  clearMatchStore,
  matchIsBusy,
  matchPollDelay,
  type MatchPollContext,
} from './useMatchStore'

const context: MatchPollContext = {
  kind: 'state',
  wantedMs: 2_000,
  lastMs: 100,
  failures: 0,
  visible: true,
  busy: true,
  saver: false,
  onAir: false,
}
const even = () => 0.5

describe('matchPollDelay', () => {
  it('keeps two seconds while something runs, because automatic replays wait for it', () => {
    expect(matchPollDelay(context)).toBe(2_000)
    expect(matchPollDelay({ ...context, saver: true })).toBe(5_000)
  })
  it('slows down when nothing is live', () => {
    expect(matchPollDelay({ ...context, busy: false })).toBe(10_000)
    expect(matchPollDelay({ ...context, busy: false, saver: true })).toBe(30_000)
    expect(matchPollDelay({ ...context, kind: 'analytics' })).toBe(15_000)
    expect(matchPollDelay({ ...context, kind: 'analytics', busy: false })).toBe(60_000)
  })
  it('leaves a slow line a pause, but never a long one', () => {
    expect(matchPollDelay({ ...context, lastMs: 1_500 })).toBe(4_500)
    expect(matchPollDelay({ ...context, lastMs: 9_000 })).toBe(10_000)
  })
  it('backs off after failures up to 15 seconds', () => {
    expect(
      [1, 2, 3, 4, 5, 20].map(failures => matchPollDelay({ ...context, failures }, even)),
    ).toEqual([1_000, 2_000, 4_000, 8_000, 15_000, 15_000])
  })
  it('stops in a hidden page, except on the big screen and the desk', () => {
    expect(matchPollDelay({ ...context, visible: false })).toBeNull()
    expect(matchPollDelay({ ...context, visible: false, onAir: true })).toBe(2_000)
  })
})

describe('matchIsBusy', () => {
  const state = (captures: string[], rallies: string[]) =>
    ({
      match: {
        captures: captures.map(status => ({ status })),
        rallies: rallies.map(processing_status => ({ processing_status })),
      },
    }) as unknown as CoachMatchState
  it('reads captures and rallies, not the status of the match', () => {
    expect(matchIsBusy(null)).toBe(true)
    expect(matchIsBusy(state(['finished'], ['completed']))).toBe(false)
    expect(matchIsBusy(state(['live'], []))).toBe(true)
    expect(matchIsBusy(state(['finished'], ['completed', 'ai_queued']))).toBe(true)
  })
})

describe('pages that share a match', () => {
  const answers = { state: '', analytics: '' }
  let hash = false
  const questions: { query: string; variables: Record<string, unknown> }[] = []
  const asked = (field: string) => questions.filter(item => item.query.includes(field))

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    questions.length = 0
    hash = true
    answers.state = JSON.stringify({
      data: {
        coachMatchState: {
          content_hash: 's1',
          match: { captures: [], rallies: [{ processing_status: 'completed' }] },
        },
      },
    })
    answers.analytics = JSON.stringify({
      data: { coachMatchAnalytics: { content_hash: 'a1', players: [{ id: 'p' }] } },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const question = JSON.parse(String(init.body)) as (typeof questions)[number]
        questions.push(question)
        if (question.query.includes('knownHash') && !hash)
          return new Response('{"errors":[{"message":"Unknown argument \\"knownHash\\""}]}', {
            status: 400,
          })
        const kind = question.query.includes('coachMatchState') ? 'state' : 'analytics'
        const field = kind === 'state' ? 'coachMatchState' : 'coachMatchAnalytics'
        const text = answers[kind]
        const current = (JSON.parse(text) as { data: Record<string, { content_hash: string }> })
          .data[field]!.content_hash
        return new Response(
          question.variables.knownHash === current
            ? JSON.stringify({ data: { [field]: { unchanged: true, content_hash: current } } })
            : text,
        )
      }),
    )
  })
  afterEach(async () => {
    await clearMatchStore()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  function page(matchId = ref('m1'), profile: 'annotation' | undefined = undefined) {
    let result!: {
      state: ReturnType<typeof useCoachMatchState>
      analytics: ReturnType<typeof useCoachAnalytics>
    }
    const wrapper = mount(
      defineComponent({
        setup() {
          result = {
            state: useCoachMatchState(matchId, profile ? { profile, refreshIntervalMs: 0 } : {}),
            analytics: useCoachAnalytics(matchId, { profile: 'summary' }),
          }
          return () => h('div')
        },
      }),
    )
    return { ...result, wrapper }
  }

  it('shows the data of the last page at once', async () => {
    const first = page()
    expect(first.state.pending.value).toBe(true)
    await vi.advanceTimersByTimeAsync(10)
    const data = first.state.data.value
    first.wrapper.unmount()
    const second = page()
    expect(second.state.pending.value).toBe(false)
    expect(second.state.data.value).toBe(data)
    expect(second.analytics.data.value?.players).toHaveLength(1)
    expect(asked('coachMatchState')).toHaveLength(1)
    second.wrapper.unmount()
  })

  it('sends the hash it knows and keeps the object when nothing changed', async () => {
    const { state, wrapper } = page()
    await vi.advanceTimersByTimeAsync(10)
    const data = state.data.value
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked('coachMatchState').map(item => item.variables.knownHash)).toEqual(['', 's1'])
    expect(state.data.value).toBe(data)
    wrapper.unmount()
  })

  it('asks for the figures soon after the state has changed', async () => {
    const { analytics, wrapper } = page()
    await vi.advanceTimersByTimeAsync(10)
    expect(asked('coachMatchAnalytics')).toHaveLength(1)
    answers.state = answers.state.replace('s1', 's2')
    answers.analytics = answers.analytics.replace('a1', 'a2')
    await vi.advanceTimersByTimeAsync(10_100)
    expect(asked('coachMatchAnalytics')).toHaveLength(2)
    expect((analytics.data.value as unknown as { content_hash: string }).content_hash).toBe('a2')
    wrapper.unmount()
  })

  it('refreshes both parts when the server announces a change of this match', async () => {
    const { wrapper } = page()
    await vi.advanceTimersByTimeAsync(10)
    for (const match_id of ['other', 'm1'])
      window.dispatchEvent(
        new CustomEvent('vollyai:match-state-invalidated', { detail: { match_id } }),
      )
    await vi.advanceTimersByTimeAsync(50)
    expect(asked('coachMatchState')).toHaveLength(2)
    expect(asked('coachMatchAnalytics')).toHaveLength(2)
    wrapper.unmount()
  })

  it('follows a page that moves to another match', async () => {
    const matchId = ref('m1')
    const { state, wrapper } = page(matchId)
    await vi.advanceTimersByTimeAsync(10)
    matchId.value = 'm2'
    await nextTick()
    expect(state.data.value).toBeNull()
    await vi.advanceTimersByTimeAsync(10)
    expect(state.data.value).not.toBeNull()
    expect(questions.at(-1)?.variables.matchId).toBe('m2')
    wrapper.unmount()
  })

  it('starts the annotation page from the server every time', async () => {
    const first = page(ref('m1'), 'annotation')
    await vi.advanceTimersByTimeAsync(10)
    expect(asked('coachMatchState')[0]?.variables.profile).toBe('annotation')
    first.wrapper.unmount()
    const second = page(ref('m1'), 'annotation')
    expect(second.state.data.value).toBeNull()
    second.wrapper.unmount()
  })

  it('loads an open page again after its data was dropped', async () => {
    const { state, wrapper } = page()
    await vi.advanceTimersByTimeAsync(10)
    await clearMatchStore()
    expect(state.data.value).toBeNull()
    await vi.advanceTimersByTimeAsync(10)
    expect(state.data.value).not.toBeNull()
    expect(asked('coachMatchState').at(-1)?.variables.knownHash).toBe('')
    wrapper.unmount()
  })

  // Last: the client then remembers for a while that this server is old.
  it('still works with a server that does not know the hash', async () => {
    hash = false
    const { state, wrapper } = page()
    await vi.advanceTimersByTimeAsync(10)
    const data = state.data.value
    expect(data).not.toBeNull()
    questions.length = 0
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked('knownHash')).toHaveLength(0)
    expect(asked('coachMatchState')).toHaveLength(1)
    expect(state.data.value).toBe(data)
    wrapper.unmount()
  })
})
