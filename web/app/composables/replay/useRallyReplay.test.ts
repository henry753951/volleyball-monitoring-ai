import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { rallyEdition } from '~/utils/stage/stagePresentation'
import { useRallyReplay } from './useRallyReplay'
import { useStageReplay } from '../stage/useStageReplay'

let analysis: { id: string } | null = null
beforeEach(() => {
  analysis = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ data: { coachRallyReplay: { rally: {}, analysis } } })),
  )
})
afterEach(() => vi.unstubAllGlobals())

it.each(['page', 'stage'])(
  'reads an open rally again when its analysis is ready (%s)',
  async on => {
    const edition = ref('clip:')
    const scope = effectScope()
    const replay = scope.run(() =>
      on === 'page'
        ? useRallyReplay(ref(on), () => edition.value).replay
        : useStageReplay(
            () => on,
            () => edition.value,
          ),
    )!
    await flushPromises()
    expect(replay.value?.analysis).toBeNull()
    const before = replay.value
    analysis = { id: 'run' }
    edition.value = 'clip:run'
    await Promise.resolve()
    // What is on screen stays until the new answer is here.
    expect(replay.value).toBe(before)
    await flushPromises()
    expect(replay.value?.analysis?.id).toBe('run')
    expect(fetch).toHaveBeenCalledTimes(2)
    scope.stop()
  },
)

it('knows a clip and an analysis only once they are complete', () => {
  const rally = (clip: string, status: string) =>
    ({ submission: { clip: { id: 'c', status: clip }, analysis: { id: 'a', status } } }) as never
  expect(rallyEdition(rally('running', 'queued'))).toBe(':')
  expect(rallyEdition(rally('completed', 'queued'))).toBe('c:')
  expect(rallyEdition(rally('completed', 'completed'))).toBe('c:a')
  expect(rallyEdition(null)).toBe(':')
})
