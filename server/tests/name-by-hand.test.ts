import { IdentitySource, UserRole } from '@volleyball-monitoring/db/client'
import { describe, expect, it, vi } from 'vitest'
import { assignTrackIdentity } from '../src/services/coach-analytics.js'

/** The teams have changed sides since the submission was made. */
const sides = { leftTeamId: 'team-left', rightTeamId: 'team-right' }
vi.mock('../src/services/canonical-match-projection.js', async original => ({
  ...(await original<object>()),
  loadCanonicalMatchProjection: async () => ({ segmentById: new Map([['rally-1', sides]]) }),
}))

describe('a name given by a person', () => {
  it.each([
    ['as submitted', 'team-left'],
    ['after a change of sides', 'team-right'],
  ])('is kept by itself and starts no matching by looks, %s', async (_when, onTheLeft) => {
    sides.leftTeamId = onTheLeft
    const assignment = {
      id: 'assignment-1',
      analysisRunId: 'run-1',
      trackId: 7,
      rosterEntryId: 'roster-1',
      source: IdentitySource.MANUAL,
    }
    const upsert = vi.fn().mockResolvedValue(assignment)
    const dropped = vi.fn()
    const tx = {
      analysisTrack: {
        findUnique: vi.fn().mockResolvedValue({
          courtSide: 'LEFT',
          firstFrame: 1n,
          lastFrame: 2n,
          metadata: null,
          analysisRun: {
            submission: {
              leftTeamId: 'team-left',
              rightTeamId: 'team-right',
              rally: { id: 'rally-1', matchId: 'match-1', ordinal: 1, set: { setNumber: 1 } },
            },
          },
        }),
      },
      matchRosterEntry: {
        findUnique: vi.fn().mockResolvedValue({ matchId: 'match-1', teamId: onTheLeft }),
      },
      trackIdentityAssignment: {
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn(),
        upsert,
        findUniqueOrThrow: vi.fn().mockResolvedValue(assignment),
      },
      reidActiveProjection: { deleteMany: dropped },
      $queryRaw: vi.fn(),
    }
    const database = {
      analysisRun: {
        findUnique: vi.fn().mockResolvedValue({
          submission: { rally: { matchId: 'match-1' } },
        }),
      },
      $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
    }

    const result = await assignTrackIdentity(database as never, {
      analysisRunId: 'run-1',
      trackId: 7,
      rosterEntryId: 'roster-1',
      userId: 'user-1',
      role: UserRole.ADMIN,
    })

    expect(result.replaced_track_ids).toEqual([])
    expect(dropped).toHaveBeenCalledOnce()
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          rosterEntryId: 'roster-1',
          source: IdentitySource.MANUAL,
          pendingCorrectionMode: null,
        }),
      }),
    )
  })
})
