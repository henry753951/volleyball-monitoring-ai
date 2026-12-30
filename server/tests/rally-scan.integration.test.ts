import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseAnnotationCommand, type ResolvedMediaAnchor } from '@volleyball-monitoring/contracts'
import { db } from '@volleyball-monitoring/db'
import { JobStatus, MediaAssetKind, Prisma, UserRole } from '@volleyball-monitoring/db/client'
import Ajv2020 from 'ajv/dist/2020.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAnnotationCommandService } from '../src/services/annotation-command.js'
import { createCorrectionDraft } from '../src/services/correction-draft.js'
import { reopenLastSet, startNextSet, swapCourtSides } from '../src/services/core-domain.js'
import { loadCanonicalMatchProjection } from '../src/services/canonical-match-projection.js'
import {
  advanceAutomaticScans,
  automateMatch,
  createMatchAutomation,
  HUMAN_RESULT,
  humanResults,
  writeLayout,
  type MatchAutomationDependencies,
} from '../src/services/match-automation.js'
import { getCoachMatchAnalytics } from '../src/services/coach-analytics.js'
import { setRallyCut, setRallyPoint } from '../src/services/rally-edit.js'
import { findHallCourts } from '../src/services/hall-court.js'
import { providerRequestSha256 } from '../src/services/provider-jobs.js'
import {
  acceptRallyProposals,
  cancelRallyScan,
  dismissRallyProposals,
  followCaptures,
  getRallyScan,
  proposalUuid,
  setAutoScan,
  startRallyScan,
} from '../src/services/rally-scan.js'

const MINUTE = 60_000_000n
const id = {
  user: randomUUID(),
  outsider: randomUUID(),
  device: randomUUID(),
  left: randomUUID(),
  right: randomUUID(),
  match: randomUUID(),
  set: randomUUID(),
  assignment: randomUUID(),
  capture: randomUUID(),
  epoch: randomUUID(),
  program: randomUUID(),
}
const segments: string[] = []
const operator = { id: id.user, role: UserRole.OPERATOR }
const outsider = { id: id.outsider, role: UserRole.OPERATOR }
const identity = { userId: id.user, role: UserRole.OPERATOR, deviceSessionId: id.device }
const target = { matchId: id.match, captureSessionId: id.capture }

const asset = (kind: MediaAssetKind, contentType: string) =>
  db.mediaAsset.create({
    data: {
      kind,
      contentType,
      bucket: 'dvr-media',
      objectKey: randomUUID(),
      byteLength: 1_000n,
      sha256: 'a'.repeat(64),
      state: 'READY',
      readyAt: new Date(),
    },
  })

beforeAll(async () => {
  for (const user of [id.user, id.outsider])
    await db.user.create({
      data: { id: user, displayName: 'Scan', email: `${user}@scan.local` },
    })
  await db.deviceSession.create({ data: { id: id.device, userId: id.user } })
  await db.team.createMany({
    data: [
      { id: id.left, name: 'Left', shortName: 'L' },
      { id: id.right, name: 'Right', shortName: 'R' },
    ],
  })
  await db.match.create({
    data: {
      id: id.match,
      title: 'Fixed camera',
      members: { create: { role: 'OPERATOR', userId: id.user } },
      matchTeams: { create: [{ teamId: id.left }, { teamId: id.right }] },
    },
  })
  await db.matchSet.create({
    data: { id: id.set, matchId: id.match, setNumber: 1, status: 'LIVE' },
  })
  await db.courtSideAssignment.create({
    data: {
      id: id.assignment,
      setId: id.set,
      leftTeamId: id.left,
      rightTeamId: id.right,
      effectiveFromRallyOrdinal: 1,
    },
  })
  await db.captureSession.create({
    data: {
      id: id.capture,
      matchId: id.match,
      sourceKind: 'fixture',
      autoScan: false,
      ingestPath: id.capture,
      status: 'FINISHED',
      health: 'OFFLINE',
    },
  })
  await db.captureEpoch.create({
    data: {
      id: id.epoch,
      captureSessionId: id.capture,
      sequenceIndex: 0,
      captureFrameOrigin: 0n,
      captureTimeOriginUs: 0n,
      sourcePtsOrigin: 0n,
      sourceTimeBaseNum: 1,
      sourceTimeBaseDen: 1_000_000,
      startedAtCaptureUs: 0n,
    },
  })
  await db.dvrProgram.create({
    data: {
      id: id.program,
      captureSessionId: id.capture,
      fpsNum: 30,
      fpsDen: 1,
      timeBaseNum: 1,
      timeBaseDen: 1_000_000,
      status: 'FINISHED',
      durationUs: 7n * MINUTE,
      liveEdgeUs: 7n * MINUTE,
    },
  })
  const init = await asset(MediaAssetKind.DVR_INIT, 'video/mp4')
  for (let index = 0n; index < 7n; index += 1n) {
    const media = await asset(MediaAssetKind.DVR_SEGMENT, 'video/mp4')
    const samples = await asset(MediaAssetKind.SAMPLE_INDEX, 'application/json')
    const row = await db.dvrSegment.create({
      data: {
        dvrProgramId: id.program,
        captureEpochId: id.epoch,
        sequenceNumber: index,
        captureStartUs: index * MINUTE,
        captureEndUs: (index + 1n) * MINUTE,
        sourcePtsStart: index * MINUTE,
        sourcePtsEnd: (index + 1n) * MINUTE,
        firstFrameIndex: index * 1_800n,
        frameCount: 1_800n,
        durationUs: MINUTE,
        initAssetId: init.id,
        mediaAssetId: media.id,
        sampleIndexAssetId: samples.id,
        readyAt: new Date(),
      },
    })
    segments.push(row.id)
  }
})

afterAll(async () => {
  const submission = { rally: { matchId: id.match } }
  await db.rally.updateMany({ where: { matchId: id.match }, data: { activeSubmissionId: null } })
  await db.rallySubmission.updateMany({
    where: submission,
    data: { analysisSourceRunId: null },
  })
  await db.analysisRun.deleteMany({ where: { submission } })
  await db.aiJob.deleteMany({ where: { submission } })
  await db.clipJob.deleteMany({ where: { submission } })
  await db.pointAward.deleteMany({ where: { submission } })
  await db.scoreLedgerEntry.deleteMany({ where: { setId: id.set } })
  await db.rallySubmission.updateMany({
    where: submission,
    data: { supersedesSubmissionId: null },
  })
  await db.rallySubmissionBoundary.deleteMany({ where: { submission } })
  await db.rallySubmissionBallEvent.deleteMany({ where: { submissionKeyPoint: { submission } } })
  await db.rallySubmissionKeyPoint.deleteMany({ where: { submission } })
  await db.rallySubmission.deleteMany({ where: submission })
  await db.rally.deleteMany({ where: { matchId: id.match } })
  await db.providerJob.deleteMany({
    where: { rallyScanChunk: { is: { scanRun: { matchId: id.match } } } },
  })
  await db.match.delete({ where: { id: id.match } }).catch(() => undefined)
})

/** One window per request over the minute that contains the target, as the media route does. */
async function createPlaybackWindow(_capture: string, captureTimeUs: bigint) {
  const index = captureTimeUs / MINUTE
  const start = index * MINUTE
  const window = await db.playbackWindow.create({
    data: {
      captureSessionId: id.capture,
      dvrProgramId: id.program,
      createdByUserId: id.user,
      captureStartUs: start,
      captureEndUs: start + MINUTE,
      presentationOriginCaptureUs: start,
      targetPlayerMediaTimeUs: captureTimeUs - start,
      mappingVersion: 1,
      mode: 'ARCHIVE',
      timelineVersion: 1n,
      expiresAt: new Date(Date.now() + 60_000),
      segments: { create: { dvrSegmentId: segments[Number(index)]!, sequenceIndex: 0 } },
    },
  })
  return {
    playback_window_id: window.id,
    mapping_version: 1,
    target_player_media_time_us: (captureTimeUs - start).toString(),
  } as never
}

const resolveCursor: Parameters<
  typeof createAnnotationCommandService
>[0]['resolveCursor'] = async cursor => {
  if (!('playback_window_id' in cursor)) throw new Error('unexpected live cursor')
  const window = await db.playbackWindow.findUniqueOrThrow({
    where: { id: cursor.playback_window_id },
    include: { segments: true },
  })
  const time = window.presentationOriginCaptureUs + BigInt(cursor.player_media_time_us)
  return {
    playback_window_id: window.id,
    capture_session_id: id.capture,
    capture_epoch_id: id.epoch,
    dvr_segment_id: window.segments[0]!.dvrSegmentId,
    source_pts: time.toString(),
    source_time_base: { num: 1, den: 1_000_000 },
    capture_time_us: time.toString(),
    capture_frame_index: ((time * 30n) / 1_000_000n).toString(),
    resolved_player_media_time_us: cursor.player_media_time_us,
    mapping_version: 1,
    snap_distance_us: '0',
    timing_precision: 'frame_exact',
  } as unknown as ResolvedMediaAnchor
}
const annotation = createAnnotationCommandService({ database: db, resolveCursor })
const accept = (ids: string[]) =>
  acceptRallyProposals(db, { annotation, createPlaybackWindow }, identity, ids)

describe('rally scan lifecycle', () => {
  let runId = ''

  it('queues hash-stable, contract-valid jobs once per program', async () => {
    const [first, second] = await Promise.all([
      startRallyScan(db, operator, target),
      startRallyScan(db, operator, target),
    ])
    expect(second).toBe(first)
    runId = first
    const jobs = await db.providerJob.findMany({
      where: { rallyScanChunk: { is: { scanRunId: runId } } },
      include: { artifacts: true },
      orderBy: { rallyScanChunk: { ordinal: 'asc' } },
    })
    expect(jobs).toHaveLength(2)
    const validate = new Ajv2020({ strict: false }).compile(
      JSON.parse(
        await readFile(
          new URL('../../packages/contracts/ai/rally-scan-job.schema.json', import.meta.url),
          'utf8',
        ),
      ),
    )
    for (const job of jobs) {
      const request = job.requestPayload as Record<string, unknown>
      expect(validate(request), JSON.stringify(validate.errors)).toBe(true)
      // PostgreSQL JSONB does not keep key order; the worker verifies this hash.
      expect(providerRequestSha256(request)).toBe(job.requestPayloadHash)
      const known = new Set(job.artifacts.map(item => item.id))
      for (const segment of request.segments as Array<Record<string, string>>) {
        expect(known.has(segment.media_artifact_id!)).toBe(true)
        expect(known.has(segment.init_artifact_id!)).toBe(true)
      }
      expect(job.artifacts.filter(item => item.artifactKind === 'DVR_INIT_SEGMENT')).toHaveLength(1)
    }
  })

  it('hides matches from users without annotation rights', async () => {
    await expect(startRallyScan(db, outsider, target)).rejects.toThrow('沒有標記權限')
    await expect(getRallyScan(db, outsider, target)).rejects.toThrow('沒有標記權限')
  })

  it('turns an accepted proposal into a READY draft and nothing more', async () => {
    const create = (startUs: bigint, endUs: bigint) =>
      db.rallyProposal.create({
        data: { scanRunId: runId, startUs, endUs, confidencePermille: 900 },
      })
    // The second rally crosses a media segment boundary.
    const first = await create(10_000_000n, 22_000_000n)
    const crossing = await create(55_000_000n, 68_000_000n)
    const clashing = await create(20_000_000n, 30_000_000n)
    const ignored = await create(90_000_000n, 99_000_000n)

    expect(await accept([first.id, crossing.id])).toMatchObject([
      { accepted: true },
      { accepted: true },
    ])
    const rallies = await db.rally.findMany({
      where: { matchId: id.match },
      include: { boundaries: { orderBy: { captureTimeUs: 'asc' } }, keyPoints: true },
      orderBy: { createdAt: 'asc' },
    })
    expect(rallies.map(r => r.boundaries.map(b => b.captureTimeUs))).toEqual([
      [10_000_000n, 22_000_000n],
      [55_000_000n, 68_000_000n],
    ])
    for (const rally of rallies) {
      expect(rally).toMatchObject({
        annotationStatus: 'READY',
        scoringTeamId: null,
        activeSubmissionId: null,
        keyPoints: [],
      })
    }

    // Retrying is harmless, and an overlapping proposal is neither shown nor accepted.
    expect(await accept([first.id])).toMatchObject([{ accepted: true, rally_id: rallies[0]!.id }])
    const [conflict] = await accept([clashing.id])
    expect(conflict!.accepted).toBe(false)
    expect(await db.rally.count({ where: { matchId: id.match, voidedAt: null } })).toBe(2)

    expect(await dismissRallyProposals(db, operator, [ignored.id])).toBe(1)
    const state = await getRallyScan(db, operator, target)
    expect(state).toMatchObject({ accepted_count: 2, dismissed_count: 1, proposals: [] })
  })

  it('goes on where a restart interrupted it', async () => {
    const add = (startUs: bigint) =>
      db.rallyProposal.create({
        data: { scanRunId: runId, startUs, endUs: startUs + 6_000_000n, confidencePermille: 900 },
      })
    // The start is stored, but the program ends before the end is.
    const open = await add(330_000_000n)
    const dying = {
      apply: async (...input: Parameters<typeof annotation.apply>) => {
        if (input[0].kind !== 'START_RALLY') await new Promise(() => undefined)
        return annotation.apply(...input)
      },
    }
    void acceptRallyProposals(db, { annotation: dying, createPlaybackWindow }, identity, [open.id])
    await vi.waitFor(async () =>
      expect(
        await db.rally.count({ where: { id: proposalUuid(open.id, 'rally'), voidedAt: null } }),
      ).toBe(1),
    )
    expect((await accept([open.id]))[0]).toMatchObject({ accepted: true })
    // Both are stored, but not that the proposal was accepted.
    await db.rallyProposal.update({ where: { id: open.id }, data: { status: 'PENDING' } })
    expect((await accept([open.id]))[0]).toMatchObject({ accepted: true })
    const rally = await db.rally.findUniqueOrThrow({
      where: { id: proposalUuid(open.id, 'rally') },
      include: { boundaries: true },
    })
    expect(rally).toMatchObject({ annotationStatus: 'READY', voidedAt: null })
    expect(rally.boundaries).toHaveLength(2)
    await db.rally.update({ where: { id: rally.id }, data: { voidedAt: new Date() } })
  })

  it('cancels outstanding provider work', async () => {
    await cancelRallyScan(db, operator, runId)
    const jobs = await db.providerJob.findMany({
      where: { rallyScanChunk: { is: { scanRunId: runId } } },
    })
    expect(jobs.every(job => job.status === JobStatus.CANCELLED && job.cancelRequestedAt)).toBe(
      true,
    )
    expect((await getRallyScan(db, operator, target))!.status).toBe('CANCELLED')
    expect(await startRallyScan(db, operator, target)).not.toBe(runId)
  })

  it('marks, submits and scores a whole match by itself, and yields to people', async () => {
    const problems: unknown[] = []
    const deps: MatchAutomationDependencies = {
      database: db,
      annotation,
      createPlaybackWindow,
      readJson: async () => null,
      readAnalysisDomain: async () => null,
      publish: () => undefined,
      onError: error => problems.push(error),
    }
    await db.rally.updateMany({ where: { matchId: id.match }, data: { voidedAt: new Date() } })
    await db.rallyScanRun.updateMany({
      where: { matchId: id.match },
      data: { status: JobStatus.CANCELLED },
    })
    const runId = await startRallyScan(db, operator, {
      ...target,
      automaticDeviceSessionId: id.device,
    })
    expect(await getRallyScan(db, operator, target)).toMatchObject({ automatic: true })
    for (let index = 0n; index < 5n; index += 1n)
      await db.rallyProposal.create({
        data: {
          scanRunId: runId,
          startUs: 100_000_000n + index * 30_000_000n,
          endUs: 110_000_000n + index * 30_000_000n,
          confidencePermille: 900,
        },
      })
    expect(await advanceAutomaticScans(deps)).toBe(true)
    expect(await advanceAutomaticScans(deps)).toBe(false)
    expect(problems).toEqual([])

    const order = async () => {
      const projection = await loadCanonicalMatchProjection(db, id.match)
      return projection.orderedSegmentIds.map(rally => projection.segmentById.get(rally)!)
    }
    const rallies = await order()
    expect(rallies).toHaveLength(5)
    expect(rallies.every(rally => rally.scoringTeamId === null)).toBe(true)

    // Left serves rallies 1, 3 and 4; right serves 2 and 5.
    for (const [index, courtX] of [-0.05, 1.04, -0.02, 0.05, 0.97].entries()) {
      const submission = await db.rallySubmission.findFirstOrThrow({
        where: { rallyId: rallies[index]!.id },
      })
      const job = await db.aiJob.create({
        data: {
          submissionId: submission.id,
          clipJobId: (await db.clipJob.findFirstOrThrow({ where: { submissionId: submission.id } }))
            .id,
          status: 'COMPLETED',
          idempotencyKey: randomUUID(),
          requestPayload: {},
          requestPayloadHash: 'a'.repeat(64),
          callbackTokenHash: 'b'.repeat(64),
          callbackTokenExpiresAt: new Date(),
        },
      })
      const run = await db.analysisRun.create({
        data: {
          aiJobId: job.id,
          submissionId: submission.id,
          analysisId: randomUUID(),
          analysisVersion: 'test',
          analysisDataSchemaVersion: '1.0.0',
          inputClipSha256: 'a'.repeat(64),
          producerName: 'test',
          producerBuildId: 'test',
          status: 'COMPLETED',
          activatedAt: new Date(),
          tracks: { create: { trackId: 1, firstFrame: 0n, lastFrame: 100n } },
        },
      })
      await db.contactEvent.create({
        data: {
          analysisRunId: run.id,
          keyPointId: randomUUID(),
          sequenceIndex: 0,
          anchorFrameIndex: 10n,
          anchorTimeUs: 1n,
          markerKind: 'CONTACT',
          isTerminal: false,
          associationState: 'RESOLVED_SINGLE',
          ballState: 'OBSERVED',
          qualityFlags: [],
          anchorOrigin: 'ai_detected',
          actors: {
            create: {
              trackId: 1,
              observationFrameIndex: 10n,
              courtX,
              courtY: 0.5,
              action: { label: 'serving' },
            },
          },
        },
      })
    }
    expect(await automateMatch(deps, id.match)).toEqual({ changed: true, complete: true })
    expect(await automateMatch(deps, id.match)).toEqual({ changed: false, complete: true })
    expect((await order()).map(rally => [rally.scoringCourtSide, rally.scoringBasis])).toEqual([
      ['right', 'next_serve'],
      ['left', 'next_serve'],
      ['left', 'next_serve'],
      ['right', 'next_serve'],
      [null, null],
    ])

    // The next rally is still being played, but its serve was seen: that decides the last one.
    const live = await db.rallyScanRun.create({
      data: {
        matchId: id.match,
        dvrProgramId: id.program,
        requestedByUserId: id.user,
        recipeNamespace: 'test',
        startUs: 0n,
        endUs: 260_000_000n,
        status: JobStatus.RUNNING,
        live: true,
        openStartUs: 252_000_000n,
        openServingSide: 'LEFT',
      },
    })
    const capture = { where: { matchId: id.match } }
    const { status } = await db.captureSession.findFirstOrThrow(capture)
    await db.captureSession.updateMany({ ...capture, data: { status: 'LIVE' } })
    await automateMatch(deps, id.match)
    expect((await order()).at(-1)).toMatchObject({ scoringCourtSide: 'left' })
    await db.rallyScanRun.delete({ where: { id: live.id } })
    await db.captureSession.updateMany({ ...capture, data: { status } })
    await automateMatch(deps, id.match)
    expect((await order()).at(-1)).toMatchObject({ scoringCourtSide: null })

    // A person decides the first rally differently: that stays, and is not called automatic.
    await db.rally.update({
      where: { id: rallies[0]!.id },
      data: { scoreResolutionState: 'RESOLVED', scoringCourtSide: 'LEFT' },
    })
    await automateMatch(deps, id.match)
    const after = await order()
    expect(after[0]).toMatchObject({ scoringCourtSide: 'left', scoringBasis: null })
    expect(after.at(-1)).toMatchObject({ officialLeftScoreAfter: 3, officialRightScoreAfter: 1 })
  })

  it('replaces its own set ends and side changes as a whole, until a person takes over', async () => {
    const projection = () => loadCanonicalMatchProjection(db, id.match)
    const ids = (await projection()).orderedSegmentIds
    const change = (at: number, setNumber: number, swapped: boolean, sidesChanged = true) => ({
      rallyId: ids[at]!,
      leftTeamId: swapped ? id.right : id.left,
      rightTeamId: swapped ? id.left : id.right,
      sidesChanged,
      ended: { setNumber, winningRallyId: ids[at - 1]!, winningTeamId: id.left },
    })
    const sizes = async () => (await projection()).sets.map(set => set.rallyIds.length)

    // Analyses came in late: the change was first seen one rally too far.
    expect(await writeLayout(db, id.match, [change(3, 1, true)])).toBe(true)
    expect(await sizes()).toEqual([3, 2])
    expect(await writeLayout(db, id.match, [change(2, 1, true)])).toBe(true)
    expect(await sizes()).toEqual([2, 3])
    // All rallies are on one row, which used to allow a single set end.
    const both = [change(2, 1, true), change(4, 2, false)]
    expect(await writeLayout(db, id.match, both)).toBe(true)
    expect(await writeLayout(db, id.match, both)).toBe(false)
    expect(await sizes()).toEqual([2, 2, 1])
    // The teams may stay on their sides after a set: then only the set ends.
    expect(await writeLayout(db, id.match, [change(2, 1, false, false)])).toBe(true)
    expect(await sizes()).toEqual([2, 3])
    expect(await db.courtSideSwapMarker.count({ where: { matchId: id.match } })).toBe(0)
    expect(await writeLayout(db, id.match, [])).toBe(true)
    expect(await sizes()).toEqual([5])

    // A person moves one: their end stays, and automation never touches the match again.
    await writeLayout(db, id.match, both)
    const second = await db.matchSet.findFirstOrThrow({ where: { winningRallyId: ids[3]! } })
    await reopenLastSet(operator, { matchId: id.match, setId: second.id })
    await startNextSet(operator, {
      matchId: id.match,
      winningTeamId: id.left,
      effectiveFromRallyId: ids[2]!,
    })
    expect(await sizes()).toEqual([2, 1, 2])
    expect(await writeLayout(db, id.match, both)).toBe(false)
    expect(await sizes()).toEqual([2, 1, 2])
  })

  it('leaves a match alone whose side change a person removed', async () => {
    const reset = () =>
      db.match.update({ where: { id: id.match }, data: { layoutByHumanAt: null } })
    await db.matchSet.updateMany({
      where: { matchId: id.match },
      data: { winningTeamId: null, winningRallyId: null, winnerAutomatic: false },
    })
    await db.courtSideSwapMarker.deleteMany({ where: { matchId: id.match } })
    await reset()
    const ids = (await loadCanonicalMatchProjection(db, id.match)).orderedSegmentIds
    const wanted = [
      {
        rallyId: ids[2]!,
        leftTeamId: id.right,
        rightTeamId: id.left,
        sidesChanged: true,
        ended: null,
      },
    ]
    expect(await writeLayout(db, id.match, wanted)).toBe(true)
    await swapCourtSides(operator, {
      setId: id.set,
      effectiveFromRallyId: ids[2]!,
      effectiveFromRallyOrdinal: 1,
      expectedLeftTeamId: id.right,
      expectedRightTeamId: id.left,
    })
    expect(await db.courtSideSwapMarker.count({ where: { matchId: id.match } })).toBe(0)
    expect(await writeLayout(db, id.match, wanted)).toBe(false)
  })

  it('turns the start round without taking the side changes from the automation', async () => {
    await db.courtSideSwapMarker.deleteMany({ where: { matchId: id.match } })
    await db.match.update({ where: { id: id.match }, data: { layoutByHumanAt: null } })
    const sides = async () => {
      const projection = await loadCanonicalMatchProjection(db, id.match)
      return projection.orderedSegmentIds.map(
        rally => projection.segmentById.get(rally)!.leftTeamId === id.left,
      )
    }
    const ids = (await loadCanonicalMatchProjection(db, id.match)).orderedSegmentIds
    const wanted = [
      {
        rallyId: ids[2]!,
        leftTeamId: id.right,
        rightTeamId: id.left,
        sidesChanged: true,
        ended: null,
      },
    ]
    expect(await writeLayout(db, id.match, wanted)).toBe(true)
    const before = await sides()
    expect(before.slice(0, 3)).toEqual([true, true, false])
    const swap = (left: string, right: string) =>
      swapCourtSides(operator, {
        setId: id.set,
        effectiveFromRallyId: ids[0]!,
        effectiveFromRallyOrdinal: 1,
        expectedLeftTeamId: left,
        expectedRightTeamId: right,
      })
    // The statistics name the same winner as every other page.
    const winners = async () => {
      const { segmentById } = await loadCanonicalMatchProjection(db, id.match)
      const { rallies } = (await getCoachMatchAnalytics(db, {
        matchId: id.match,
        userId: id.user,
        role: UserRole.OPERATOR,
      }))!
      expect(rallies.map(rally => [rally.id, rally.scoring_team_id])).toEqual(
        rallies.map(rally => [rally.id, segmentById.get(rally.id)!.scoringTeamId]),
      )
      return segmentById.get(ids[1]!)!.scoringTeamId
    }
    await db.rallySubmission.updateMany({
      where: { rallyId: ids[1]! },
      data: { autoScoringCourtSide: 'LEFT', autoScoringBasis: 'next_serve' },
    })
    expect(await winners()).toBe(id.left)
    await swap(id.left, id.right)
    expect(await winners()).toBe(id.right)
    expect(await sides()).toEqual(before.map(left => !left))
    const match = await db.match.findUniqueOrThrow({ where: { id: id.match } })
    expect(match.layoutByHumanAt).toBeNull()
    await swap(id.right, id.left)
    expect(await sides()).toEqual(before)
  })

  it('keeps a known result when the analysis cannot be read, and tries again', async () => {
    const problems: unknown[] = []
    let broken = true
    const deps: MatchAutomationDependencies = {
      database: db,
      annotation,
      createPlaybackWindow,
      readJson: async () => null,
      readAnalysisDomain: async () => {
        if (broken) throw new Error('storage is away')
        return {}
      },
      publish: () => undefined,
      onError: error => problems.push(error),
    }
    const last = (await loadCanonicalMatchProjection(db, id.match)).orderedSegmentIds.at(-1)!
    const asset = await db.mediaAsset.create({
      data: {
        kind: MediaAssetKind.ANALYSIS_DATA,
        contentType: 'application/octet-stream',
        bucket: 'analysis',
        objectKey: randomUUID(),
        byteLength: 10n,
        state: 'READY',
      },
    })
    await db.analysisRun.updateMany({
      where: { submission: { rallyId: last } },
      data: { rawAnalysisDataAssetId: asset.id },
    })
    await db.rallySubmission.updateMany({
      where: { rallyId: last },
      data: { autoScoringCourtSide: 'RIGHT', autoScoringBasis: 'team_activity' },
    })
    const known = () =>
      db.rallySubmission.findFirstOrThrow({
        where: { rallyId: last },
        select: { autoScoringCourtSide: true },
      })
    expect((await automateMatch(deps, id.match)).complete).toBe(false)
    expect(problems).toHaveLength(1)
    expect(await known()).toEqual({ autoScoringCourtSide: 'RIGHT' })
    broken = false
    expect((await automateMatch(deps, id.match)).complete).toBe(true)
    expect(await known()).toEqual({ autoScoringCourtSide: null })
  })

  it('looks again only when something changed', async () => {
    let published = 0
    const automation = createMatchAutomation({
      database: db,
      annotation,
      createPlaybackWindow,
      readJson: async () => null,
      readAnalysisDomain: async () => null,
      publish: matchId => (published += matchId === id.match ? 1 : 0),
      onError: () => undefined,
    })
    await db.rallySubmission.updateMany({
      where: { rally: { matchId: id.match } },
      data: { autoScoringCourtSide: null, autoScoringBasis: null },
    })
    await automation.tick()
    expect(published).toBe(1)
    await automation.tick()
    expect(published).toBe(1)

    // The serve of the second rally was none: its real one came from the other side.
    const ids = (await loadCanonicalMatchProjection(db, id.match)).orderedSegmentIds
    const run = await db.analysisRun.findFirstOrThrow({
      where: { submission: { rallyId: ids[1]! } },
      include: { contactEvents: { include: { actors: true } } },
    })
    const first = run.contactEvents[0]!
    const winner = async () =>
      (await db.rallySubmission.findFirstOrThrow({ where: { rallyId: ids[0]!, status: 'ACTIVE' } }))
        .autoScoringCourtSide
    const before = first.actors[0]!
    await db.contactEvent.create({
      data: {
        analysisRunId: run.id,
        keyPointId: randomUUID(),
        sequenceIndex: 1,
        anchorFrameIndex: 90n,
        anchorTimeUs: 1_500_000n,
        markerKind: 'CONTACT',
        isTerminal: false,
        associationState: 'RESOLVED_SINGLE',
        ballState: 'OBSERVED',
        qualityFlags: [],
        anchorOrigin: 'ai_detected',
        actors: {
          create: {
            trackId: 1,
            observationFrameIndex: 90n,
            courtX: 1 - before.courtX!,
            courtY: 0.5,
            action: { label: 'serving' },
          },
        },
      },
    })
    await db.rally.update({
      where: { id: ids[0]! },
      data: { scoreResolutionState: 'PENDING', scoringCourtSide: null, scoringTeamId: null },
    })
    await automation.tick()
    const was = await winner()
    expect(was).toBe(before.courtX! < 0.5 ? 'LEFT' : 'RIGHT')
    await db.analysisContactEdit.create({
      data: {
        analysisRunId: run.id,
        contactId: first.keyPointId,
        baseKeyPointId: first.keyPointId,
        frameIndex: first.anchorFrameIndex,
        deleted: true,
        revision: 1n,
        updatedByUserId: id.user,
      },
    })
    await db.analysisRun.update({ where: { id: run.id }, data: { reviewRevision: 1n } })
    await automation.tick()
    expect(await winner()).toBe(was === 'LEFT' ? 'RIGHT' : 'LEFT')
  })

  it('credits a corrected rally to the team that stands there after a side change', async () => {
    const ids = (await loadCanonicalMatchProjection(db, id.match)).orderedSegmentIds
    await swapCourtSides(operator, {
      setId: id.set,
      effectiveFromRallyId: ids[1]!,
      effectiveFromRallyOrdinal: 1,
      expectedLeftTeamId: id.left,
      expectedRightTeamId: id.right,
    })
    const target = ids[3]!
    const before = await db.rallySubmission.findFirstOrThrow({
      where: { rallyId: target, status: 'ACTIVE' },
    })
    const draft = await createCorrectionDraft(db, before.id, identity)
    const room = `match:${id.match}:capture:${id.capture}`
    const send = (kind: string, base: string, payload: object) =>
      annotation.apply(
        parseAnnotationCommand({
          schema_version: kind === 'SET_RALLY_OUTCOME' ? '3.0.0' : '2.0.0',
          command_id: randomUUID(),
          room_id: room,
          base_revision: base,
          rally_id: target,
          kind,
          payload,
        }),
        identity,
      )
    const revision = BigInt(draft.revision)
    expect(
      await send('SET_RALLY_OUTCOME', revision.toString(), {
        score_resolution: 'resolved',
        scoring_court_side: 'left',
      }),
    ).toMatchObject({ type: 'command_ack' })
    expect(await send('SUBMIT_RALLY', (revision + 1n).toString(), {})).toMatchObject({
      type: 'command_ack',
    })
    const projected = (await loadCanonicalMatchProjection(db, id.match)).segmentById.get(target)
    expect(projected).toMatchObject({ scoringCourtSide: 'left', scoringTeamId: id.right })

    // Correcting only contacts, twice, after yet another side change: the team stays.
    await swapCourtSides(operator, {
      setId: id.set,
      effectiveFromRallyId: ids[2]!,
      effectiveFromRallyOrdinal: 1,
      expectedLeftTeamId: id.right,
      expectedRightTeamId: id.left,
    })
    for (let round = 0; round < 2; round += 1) {
      const active = await db.rallySubmission.findFirstOrThrow({
        where: { rallyId: target, status: 'ACTIVE' },
      })
      const again = await createCorrectionDraft(db, active.id, identity)
      expect(await send('SUBMIT_RALLY', again.revision, {})).toMatchObject({ type: 'command_ack' })
      expect(
        await db.rallySubmission.findFirstOrThrow({
          where: { rallyId: target, status: 'ACTIVE' },
        }),
      ).toMatchObject({ scoringTeamId: id.right, scoringCourtSide: 'RIGHT', leftTeamId: id.left })
    }

    // A result that came in after the layout was worked out stops the write.
    await db.courtSideSwapMarker.deleteMany({ where: { matchId: id.match } })
    await db.match.update({ where: { id: id.match }, data: { layoutByHumanAt: null } })
    const wanted = [
      {
        rallyId: ids[1]!,
        leftTeamId: id.right,
        rightTeamId: id.left,
        sidesChanged: true,
        ended: null,
      },
    ]
    expect(await writeLayout(db, id.match, wanted, 'older results')).toBe(false)

    // A point given with one press is stored by side: it must not move to the other team either.
    const seen = humanResults(
      await db.rally.findMany({
        where: { matchId: id.match, voidedAt: null, activeSubmissionId: { not: null } },
        select: HUMAN_RESULT,
      }),
    )
    await setRallyPoint(db, annotation, identity, { rallyId: ids[2]!, point: 'left' })
    expect(await writeLayout(db, id.match, wanted, seen)).toBe(false)
  })

  it('cuts a rally at its start, takes out the touch before and numbers the rest again', async () => {
    const rallyId = randomUUID()
    const command = (kind: string, base: number, payload: object) =>
      annotation.apply(
        parseAnnotationCommand({
          schema_version: '3.0.0',
          command_id: randomUUID(),
          room_id: `match:${id.match}:capture:${id.capture}`,
          base_revision: String(base),
          rally_id: rallyId,
          kind,
          payload,
        }),
        identity,
      )
    const at = async (seconds: number) => {
      const window: { playback_window_id: string; target_player_media_time_us: string } =
        await createPlaybackWindow(id.capture, BigInt(seconds) * 1_000_000n)
      return {
        playback_cursor: {
          playback_window_id: window.playback_window_id,
          mapping_version: 1,
          player_media_time_us: window.target_player_media_time_us,
          observation_source: 'current_time_fallback',
          presented_frames: null,
          seek_generation: 0,
          cursor_status: 'ready',
        },
      }
    }
    const kinds = ['START_RALLY', ...Array(3).fill('CREATE_CONTACT_KEY_POINT'), 'END_RALLY']
    for (const [base, seconds] of [362, 363, 365, 367, 369].entries())
      expect(await command(kinds[base]!, base, await at(seconds))).toMatchObject({
        type: 'command_ack',
      })
    expect(await command('SUBMIT_RALLY', 5, {})).toMatchObject({ type: 'command_ack' })
    await setRallyCut(
      db,
      {
        annotation,
        resolveFrame: async (_capture, time) => {
          const { playback_cursor: cursor } = await at(Number(time) / 1_000_000)
          return { anchor: await resolveCursor(cursor as never, operator), cursor }
        },
      },
      identity,
      { rallyId, edge: 'start', captureTimeUs: 364_000_000n },
    )
    const submission = await db.rallySubmission.findFirstOrThrow({
      where: { rallyId, status: 'ACTIVE' },
      include: { keyPoints: { orderBy: { sequenceIndex: 'asc' } } },
    })
    expect(submission.keyPoints.map(point => [point.sequenceIndex, point.captureTimeUs])).toEqual([
      [0, 365_000_000n],
      [1, 367_000_000n],
    ])
    await db.rally.update({ where: { id: rallyId }, data: { voidedAt: new Date() } })
  })

  it('does not overrule a deliberate unknown', async () => {
    const ids = (await loadCanonicalMatchProjection(db, id.match)).orderedSegmentIds
    const rally = await db.rally.findFirstOrThrow({
      where: { id: ids[1]! },
      select: { id: true, annotationRevision: true },
    })
    await db.annotationOperation.create({
      data: {
        rallyId: rally.id,
        userId: id.user,
        deviceSessionId: id.device,
        clientMutationId: randomUUID(),
        baseRevision: rally.annotationRevision,
        resultRevision: rally.annotationRevision + 1n,
        operationKind: 'SET_RALLY_OUTCOME',
        payload: { score_resolution: 'unknown', scoring_court_side: null },
        payloadHash: 'c'.repeat(64),
      },
    })
    await automateMatch(
      {
        database: db,
        annotation,
        createPlaybackWindow,
        readJson: async () => null,
        readAnalysisDomain: async () => null,
        publish: () => undefined,
        onError: () => undefined,
      },
      id.match,
    )
    const projected = (await loadCanonicalMatchProjection(db, id.match)).segmentById.get(rally.id)
    expect(projected).toMatchObject({ scoringTeamId: null, scoringBasis: null })
  })

  it('keeps a run going after a passing failure', async () => {
    const run = await db.rallyScanRun.findFirstOrThrow({
      where: { matchId: id.match, automaticDeviceSessionId: { not: null } },
    })
    const proposal = await db.rallyProposal.create({
      data: {
        scanRunId: run.id,
        startUs: 300_000_000n,
        endUs: 308_000_000n,
        confidencePermille: 900,
      },
    })
    let away = true
    const deps: MatchAutomationDependencies = {
      database: db,
      annotation,
      createPlaybackWindow: async (capture, time) => {
        if (away) throw new Error('storage is away')
        return createPlaybackWindow(capture, time)
      },
      readJson: async () => null,
      readAnalysisDomain: async () => null,
      publish: () => undefined,
      onError: () => undefined,
    }
    await advanceAutomaticScans(deps)
    const open = await db.rallyProposal.findUniqueOrThrow({ where: { id: proposal.id } })
    expect(open.status).toBe('PENDING')
    away = false
    expect(await advanceAutomaticScans(deps)).toBe(true)
    const done = await db.rallyProposal.findUniqueOrThrow({ where: { id: proposal.id } })
    expect(done.status).toBe('ACCEPTED')
  })

  it('stops an automatic run whose session was signed out, and says so', async () => {
    const run = await db.rallyScanRun.findFirstOrThrow({
      where: { matchId: id.match, automaticDeviceSessionId: { not: null } },
    })
    await db.rallyProposal.create({
      data: {
        scanRunId: run.id,
        startUs: 400n * 1_000_000n,
        endUs: 409n * 1_000_000n,
        confidencePermille: 900,
      },
    })
    await db.deviceSession.update({ where: { id: id.device }, data: { revokedAt: new Date() } })
    const proposalId = (
      await db.rallyProposal.findFirstOrThrow({ where: { scanRunId: run.id, status: 'PENDING' } })
    ).id
    await advanceAutomaticScans({
      database: db,
      annotation,
      createPlaybackWindow,
      readJson: async () => null,
      readAnalysisDomain: async () => null,
      publish: () => undefined,
      onError: () => undefined,
    })
    const state = await getRallyScan(db, operator, target)
    expect(state).toMatchObject({
      automatic: false,
      error_message: expect.stringContaining('已登出'),
      proposals: [{ proposal_id: proposalId }],
    })
  })
})

describe('following a capture', () => {
  it('looks at stored media step by step until the capture has ended', async () => {
    const fail = (error: unknown) => {
      throw error
    }
    const follow = async () =>
      (await followCaptures(db, fail)).filter(matchId => matchId === id.match).length
    expect(await follow()).toBe(0)
    await expect(setAutoScan(db, outsider, { ...target, enabled: true })).rejects.toThrow()
    await setAutoScan(db, operator, { ...target, enabled: true })

    // Nobody is signed in to mark for, so it waits.
    await db.deviceSession.updateMany({
      where: { userId: id.user },
      data: { revokedAt: new Date() },
    })
    expect(await follow()).toBe(0)
    await db.deviceSession.update({ where: { id: id.device }, data: { revokedAt: null } })
    expect(await follow()).toBe(1)
    const run = await db.rallyScanRun.findFirstOrThrow({
      where: { dvrProgramId: id.program, live: true },
    })
    expect(run.requestedByUserId).toBe(id.user)
    expect(await follow()).toBe(0)
    const asked = () =>
      db.rallyScanChunk
        .findFirstOrThrow({
          where: { scanRunId: run.id },
          orderBy: { ordinal: 'desc' },
          select: { providerJob: { select: { requestPayload: true } } },
        })
        .then(chunk => chunk.providerJob.requestPayload)
    expect(await asked()).not.toHaveProperty('court')
    // Whoever locks the court wants the rallies found with it too.
    const court = [0.0364, -0.01806, 0.1761, 0.00068, -0.01216, 0.6805, 0.00119, -0.03507, 1]
    await db.match.update({
      where: { id: id.match },
      data: {
        courtLines: {
          mode: 'locked',
          locks: [{ captureSessionId: null, fromUs: '0', courtToImage: court }],
        },
      },
    })

    const look = async (cursorUs: bigint) => {
      const chunk = await db.rallyScanChunk.findFirstOrThrow({
        where: { scanRunId: run.id },
        orderBy: { ordinal: 'desc' },
      })
      await db.rallyScanChunk.update({
        where: { id: chunk.id },
        data: { materializedAt: new Date() },
      })
      await db.rallyScanRun.update({
        where: { id: run.id },
        data: {
          cursorUs,
          endUs: chunk.coreEndUs,
          ...(chunk.final ? { status: JobStatus.COMPLETED } : {}),
        },
      })
      return chunk
    }
    expect(await look(5n * MINUTE)).toMatchObject({ coreEndUs: 5n * MINUTE, final: false })
    expect(await follow()).toBe(1)
    expect(await asked()).toHaveProperty('court.court_to_image', court)
    expect(await look(7n * MINUTE)).toMatchObject({
      coreStartUs: 5n * MINUTE,
      coreEndUs: 7n * MINUTE,
      final: true,
    })
    expect(await follow()).toBe(0)
    // What a stream showed during a pause is left out, unless it was a slip of the finger.
    const resumeAt = async (sourceKind: string, endUs: bigint) => {
      await db.captureSession.update({
        where: { id: id.capture },
        data: { sourceKind, status: 'LIVE' },
      })
      await db.rallyScanRun.update({
        where: { id: run.id },
        data: { status: JobStatus.RUNNING, cursorUs: endUs, endUs, openStartUs: endUs },
      })
      await setAutoScan(db, operator, { ...target, enabled: false })
      await setAutoScan(db, operator, { ...target, enabled: true })
      return db.rallyScanRun.findUniqueOrThrow({ where: { id: run.id } })
    }
    const { captureEndUs: newest } = await db.dvrSegment.findFirstOrThrow({
      where: { dvrProgramId: id.program, readyAt: { not: null }, isGap: false },
      orderBy: { captureEndUs: 'desc' },
    })
    expect(await resumeAt('rtmp', MINUTE)).toMatchObject({
      cursorUs: newest,
      endUs: newest,
      openStartUs: null,
    })
    expect((await resumeAt('rtmp', newest - 5_000_000n)).cursorUs).toBe(newest - 5_000_000n)
    expect((await resumeAt('local_mp4', MINUTE)).cursorUs).toBe(MINUTE)
    await db.captureSession.update({
      where: { id: id.capture },
      data: { sourceKind: 'fixture', status: 'FINISHED' },
    })

    const jobs = await db.rallyScanChunk.findMany({ where: { scanRunId: run.id } })
    await db.rallyScanRun.delete({ where: { id: run.id } })
    await db.providerJob.deleteMany({ where: { id: { in: jobs.map(job => job.providerJobId) } } })
    await setAutoScan(db, operator, { ...target, enabled: false })
  })
})

describe('finding the court of a still camera', () => {
  const court = [0.0364, -0.01806, 0.1761, 0.00068, -0.01216, 0.6805, 0.00119, -0.03507, 1]
  const step = () =>
    findHallCourts({
      database: db,
      readJson: async () => ({ court_to_image: court }),
      onError: error => {
        throw error
      },
    }).then(changed => changed.filter(matchId => matchId === id.match).length)
  const asked = () =>
    db.providerJob.findMany({
      where: { idempotencyKey: { startsWith: `court-hall:${id.capture}:` } },
      include: { artifacts: true },
    })

  it('asks the engine, uses the answer and looks at the film again', async () => {
    await db.captureSession.update({
      where: { id: id.capture },
      data: { status: 'LIVE', autoScan: true },
    })
    const lock = {
      mode: 'locked',
      locks: [{ captureSessionId: null, fromUs: '0', courtToImage: court }],
    }
    await db.match.update({ where: { id: id.match }, data: { courtLines: lock } })
    expect(await step()).toBe(0)
    expect(await asked()).toHaveLength(0)

    await db.match.update({ where: { id: id.match }, data: { courtLines: Prisma.DbNull } })
    expect(await step()).toBe(0)
    const [job] = await asked()
    expect(job!.requestPayload).toMatchObject({
      recipe_namespace: 'court-find/empty-hall-v1',
      core_start_us: '0',
      core_end_us: '180000000',
    })
    // It waits for the answer instead of asking twice.
    expect(await step()).toBe(0)
    expect(await asked()).toHaveLength(1)

    const input = job!.artifacts[0]!
    await db.providerJobArtifact.create({
      data: {
        providerJobId: job!.id,
        mediaAssetId: input.mediaAssetId,
        direction: 'OUTPUT',
        artifactKind: 'RALLY_SCAN_RESULT',
        ordinal: 0,
        required: true,
        schemaVersion: '1.0.0',
        sha256: input.sha256,
        byteLength: input.byteLength,
        contentType: 'application/json',
      },
    })
    await db.providerJob.update({ where: { id: job!.id }, data: { status: JobStatus.COMPLETED } })
    // One film is never searched twice at the same time.
    await db.rallyScanRun.updateMany({
      where: { dvrProgramId: id.program, status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] } },
      data: { status: JobStatus.COMPLETED },
    })
    const before = await db.rallyScanRun.count({ where: { dvrProgramId: id.program, live: false } })
    expect(await step()).toBe(1)
    const match = await db.match.findUniqueOrThrow({ where: { id: id.match } })
    expect(match.courtLines).toEqual({
      mode: 'auto',
      locks: [],
      seen: [{ captureSessionId: id.capture, fromUs: '0', courtToImage: court }],
    })
    const runs = await db.rallyScanRun.findMany({
      where: { dvrProgramId: id.program, live: false },
      orderBy: { createdAt: 'desc' },
      include: { chunks: { include: { providerJob: true } } },
    })
    expect(runs).toHaveLength(before + 1)
    expect(runs[0]!.automaticDeviceSessionId).toBe(id.device)
    expect(runs[0]!.chunks[0]!.providerJob.requestPayload).toHaveProperty(
      'court.court_to_image',
      court,
    )
    // The same court again changes nothing.
    expect(await step()).toBe(0)

    const jobs = [job!.id, ...runs[0]!.chunks.map(chunk => chunk.providerJobId)]
    await db.rallyScanRun.delete({ where: { id: runs[0]!.id } })
    await db.providerJob.deleteMany({ where: { id: { in: jobs } } })
  })
})
