// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createAnalysisReviewService } from './analysis-review.service'

const state = {
  analysis_run_id: 'run',
  revision: '1',
  status: 'editing',
  computed_revision: null,
  approved_revision: null,
  ball_corrections: [],
  player_bbox_corrections: [],
  action_corrections: [],
  contact_actor_corrections: [],
  contact_actor_projections: [],
  contact_time_corrections: [],
  contact_edits: [],
}
const request = vi.fn(async () => Response.json(state))
const online = vi.spyOn(navigator, 'onLine', 'get')
beforeEach(() => {
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('WebSocket', undefined)
  request.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

it('says that a change is not sent instead of trying without end, and sends it later', async () => {
  const review = createAnalysisReviewService('run', { analysisReviewWsUrl: () => 'ws://x' })
  await vi.waitFor(() => expect(review.loadedAnalysisRunId.value).toBe('run'))
  online.mockReturnValue(false)
  review.setContactActor('hit', 4)
  await expect(review.applyChanges()).rejects.toThrow()
  expect(review.dirtyCount.value).toBe(1)
  online.mockReturnValue(true)
  // Pressed twice: the second one waits for the first and has nothing left to send.
  await Promise.all([review.applyChanges(), review.applyChanges()])
  expect(review.dirtyCount.value).toBe(0)
  expect(
    request.mock.calls.filter(
      call => (call as unknown[])[1] && 'method' in ((call as unknown[])[1] as object),
    ),
  ).toHaveLength(1)
  review.dispose()
})
