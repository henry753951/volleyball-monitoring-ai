import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { ResolvedMediaAnchor } from '@volleyball-monitoring/contracts'
import { db } from '@volleyball-monitoring/db'
import { JobStatus, MediaAssetKind, UserRole } from '@volleyball-monitoring/db/client'
import Ajv2020 from 'ajv/dist/2020.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAnnotationCommandService } from '../src/services/annotation-command.js'
import { providerRequestSha256 } from '../src/services/provider-jobs.js'
import {
  acceptRallyProposals,
  cancelRallyScan,
  dismissRallyProposals,
  getRallyScan,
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

const annotation = createAnnotationCommandService({
  database: db,
  resolveCursor: async cursor => {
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
  },
})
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
      orderBy: { displayOrdinal: 'asc' },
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
})
