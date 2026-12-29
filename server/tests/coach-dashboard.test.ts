import type { PrismaClient } from '@volleyball-monitoring/db'
import { UserRole } from '@volleyball-monitoring/db/client'
import { describe, expect, it, vi } from 'vitest'
import { segmentStartCaptureTimeUs } from '../src/domain/rally-display-order.js'
import { getCoachMatchState } from '../src/services/coach-dashboard.js'
import { selectDisplayAnalysis } from '../src/services/display-result.js'
import { resolveEffectiveContactFrame } from '../src/services/effective-contact-frame.js'

describe('coach dashboard analysis failover', () => {
  const previous = { id: 'previous', status: 'COMPLETED' }

  it('keeps the previous completed analysis while the replacement is unfinished', () => {
    expect(selectDisplayAnalysis({ id: 'replacement', status: 'RUNNING' }, previous)).toEqual({
      analysis: previous,
      source: 'previous',
    })
  })

  it('switches to the replacement only after it completes', () => {
    const replacement = { id: 'replacement', status: 'COMPLETED' }
    expect(selectDisplayAnalysis(replacement, previous)).toEqual({
      analysis: replacement,
      source: 'current',
    })
  })

  it('projects an explicitly reused analysis before walking predecessor history', () => {
    const reused = { id: 'reused', status: 'COMPLETED' }
    expect(
      selectDisplayAnalysis({ id: 'replacement', status: 'RUNNING' }, previous, reused),
    ).toEqual({
      analysis: reused,
      source: 'reused',
    })
  })

  it('does not expose an unfinished first analysis', () => {
    expect(selectDisplayAnalysis({ id: 'first', status: 'FAILED' }, null)).toEqual({
      analysis: null,
      source: null,
    })
  })
})

describe('effective contact frame projection', () => {
  const event = {
    keyPointId: 'contact-1',
    anchorFrameIndex: 72n,
    resolvedFrameIndex: 75n,
  }

  it('uses the persisted resolved frame when no human correction exists', () => {
    expect(resolveEffectiveContactFrame(event, new Map())).toBe(75n)
  })

  it('uses a human correction before the resolved and anchor frames', () => {
    expect(resolveEffectiveContactFrame(event, new Map([['contact-1', 79n]]))).toBe(79n)
  })

  it('falls back to the original anchor when analysis has no resolved frame', () => {
    expect(resolveEffectiveContactFrame({ ...event, resolvedFrameIndex: null }, new Map())).toBe(
      72n,
    )
  })
})

describe('derived rally display order', () => {
  it('uses the START boundary rather than stored or legacy naming state', () => {
    expect(
      segmentStartCaptureTimeUs({
        boundaries: [{ captureTimeUs: 5_000_000n, kind: 'START' }],
        keyPoints: [{ captureTimeUs: 1_000_000n, markerKind: 'SERVICE' }],
      }),
    ).toBe(5_000_000n)
  })
})

describe('coach page profile', () => {
  const at = new Date('2026-08-20T00:00:00Z')
  const analysis = {
    id: 'run-1',
    status: 'COMPLETED',
    analysisVersion: 'v1',
    summary: { note: 'long' },
    identityMappingCompletedAt: null,
    rawAnalysisDataAsset: { byteLength: 5n },
    artifacts: [],
    analysisDataManifest: { fpsNum: 60, fpsDen: 1, chunks: [] },
    tracks: [{ firstFrame: 0n, lastFrame: 1n }],
    contactEvents: [
      {
        keyPointId: 'k1',
        anchorFrameIndex: 0n,
        resolvedFrameIndex: null,
        anchorOrigin: 'ai_detected',
        detectionConfidence: 1,
      },
    ],
    contactTimeCorrections: [],
    contactEdits: [],
    _count: { tracks: 1, segments: 2, contactEvents: 1 },
  }
  const match = {
    id: 'match-1',
    title: 'Fixture',
    status: 'LIVE',
    clipPreRollUs: 0n,
    clipPostRollUs: 0n,
    matchTeams: [],
    sets: [
      {
        id: 'set-1',
        setNumber: 1,
        status: 'LIVE',
        leftScore: 0,
        rightScore: 0,
        scoreRevision: 0,
        winningTeamId: null,
        winningRallyId: null,
        sideAssignments: [],
      },
    ],
    captureSessions: [],
    courtSideSwapMarkers: [],
    rallies: [
      {
        id: 'rally-1',
        ordinal: 1,
        displaySetNumber: 1,
        annotationRevision: 1n,
        processingStatus: 'COMPLETED',
        scoringCourtSide: 'LEFT',
        scoringTeamId: 'team-left',
        sideAssignmentId: 'side-1',
        sideAssignmentReversed: false,
        sideAssignment: { leftTeamId: 'team-left', rightTeamId: 'team-right' },
        set: { id: 'set-1', setNumber: 1 },
        program: { captureSessionId: 'capture-1' },
        activeSubmission: {
          id: 'submission-1',
          submittedAt: at,
          scoreResolutionState: 'RESOLVED',
          scoringCourtSide: 'LEFT',
          scoringTeamId: 'team-left',
          supersedesSubmissionId: null,
          leftTeamId: 'team-left',
          rightTeamId: 'team-right',
          sideAssignmentId: 'side-1',
          sideAssignmentReversed: false,
          keyPoints: [
            {
              id: 'k1',
              sequenceIndex: 0,
              markerKind: 'CONTACT',
              isTerminal: false,
              captureTimeUs: 1n,
              captureFrameIndex: 1n,
              ballEvent: null,
            },
          ],
          boundaries: [{ kind: 'START', captureTimeUs: 1n, captureFrameIndex: 1n }],
          clipJobs: [],
          aiJobs: [],
          analysisRuns: [analysis],
          analysisSourceRun: null,
          supersedes: null,
        },
      },
    ],
  }
  const read = (profile?: 'coach') => {
    const database = {
      match: { findFirst: vi.fn().mockResolvedValue(match) },
      rally: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaClient
    return getCoachMatchState(database, {
      matchId: 'match-1',
      userId: 'coach-1',
      role: UserRole.COACH,
      ...(profile ? { profile } : {}),
    })
  }

  it('leaves out what only the annotation page reads and changes nothing else', async () => {
    const full = structuredClone(await read())!
    const coach = (await read('coach'))!
    const submission = full.match.rallies[0]!.submission as Record<string, unknown>
    expect(submission.processing).toBeDefined()
    expect(submission.key_points).toHaveLength(1)

    submission.key_points = []
    submission.boundaries = []
    delete submission.processing
    const run = submission.analysis as Record<string, unknown>
    for (const field of [
      'summary',
      'contact_points',
      'byte_length',
      'coverage_start_capture_time_us',
      'coverage_end_capture_time_us',
    ])
      delete run[field]
    expect(coach).toEqual(full)
    expect(coach.match.rallies[0]!.submission.contact_count).toBe(1)
  })
})
