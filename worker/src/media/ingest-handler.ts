import { rescalePtsToUs, type FfprobeFrame, type Rational } from '@volleyball-monitoring/media'
import {
  INTERNAL_MEDIA_SCHEMA_VERSION,
  buildArtifactPlan,
  idempotencyKey,
  metadataFor,
  planObjectLocation,
  sourceContentSha256,
  sourceIdentityHash,
  type ArtifactKind,
  type ArtifactSourceBytes,
} from './artifacts.js'
import { parseFinalizedRecording, type FinalizedRecording } from './finalized-recording.js'
import { runFfprobe, type ProbeOptions } from './ffprobe.js'
import {
  MediaIngestEnvelope as MediaIngestEnvelopeSchema,
  type MediaIngestEnvelope,
} from './indexer-runtime.js'
import type { MediaObjectStore } from './ingest.js'
import type {
  DvrProgramProfile,
  FinalizedSegmentReservationInput,
  PrismaIngestRepository,
} from './prisma-ingest-repository.js'

const SIGNED_DECIMAL = /^(?:0|-[1-9][0-9]*|[1-9][0-9]*)$/
const POSITIVE_DECIMAL = /^[1-9][0-9]*$/
/** A film with few keyframes comes in long pieces; their frame list is long as well. */
const PROBE_MAX_OUTPUT_BYTES = 32_000_000

/** Every frame gets decoded: a big piece needs longer, within the 300 s the job may take. */
export function probeTimeoutMs(byteLength: bigint): number {
  return Math.min(240_000, Math.max(60_000, Number(byteLength / 1_000n)))
}

export type ProbeResult = {
  frames: FfprobeFrame[]
  timeBase: Rational
  streamEndPtsExclusive?: bigint
}

export type IngestArtifactSource = {
  read(
    recording: FinalizedRecording,
    options?: { signal?: AbortSignal },
  ): Promise<ArtifactSourceBytes>
}

export type HandlerDeps = {
  spoolRoot: string
  bucket: string
  repository: Pick<
    PrismaIngestRepository,
    'reserveUploading' | 'recordArtifactExpectations' | 'publishReady'
  >
  store: MediaObjectStore
  source: IngestArtifactSource
  probe?: (path: string, options: ProbeOptions) => Promise<ProbeResult>
  profile: (
    captureSessionId: string,
    observed: {
      frameCount: bigint
      timeBase: Rational
      durationPts: bigint
    },
  ) => Promise<DvrProgramProfile>
}

type FinalizedMediaProbeErrorCode = 'NO_VIDEO_SAMPLES' | 'INVALID_SAMPLE_TIMING'

export type PlaybackFragmentProjection = {
  byteOffset: bigint
  byteLength: bigint
  durationUs: bigint
}

function deterministicProbeError(
  code: FinalizedMediaProbeErrorCode,
  message: string,
): Error & { code: FinalizedMediaProbeErrorCode; permanent: true; retryable: true } {
  return Object.assign(new Error(message), {
    code,
    permanent: true as const,
    retryable: true as const,
  })
}

function invalidSampleTiming(): Error {
  return deterministicProbeError(
    'INVALID_SAMPLE_TIMING',
    'Finalized media sample timing is invalid.',
  )
}

/** Shortest step two samples may be apart: later steps tell them apart by whole microseconds. */
function shortestStepPts(timeBase: Rational): bigint {
  const ticksPerSecond = timeBase.den
  const microseconds = timeBase.num * 1_000_000n
  return (ticksPerSecond + microseconds - 1n) / microseconds
}

/** The usual distance between two frames, for the places where the file does not tell it. */
function usualFrameDurationPts(
  times: readonly (bigint | null)[],
  packetDurations: readonly (bigint | null)[],
): bigint | null {
  const known = times.filter(time => time !== null).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const steps = known
    .slice(1)
    .map((time, index) => time - known[index]!)
    .filter(step => step > 0n)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return steps[steps.length >> 1] ?? packetDurations.find(duration => duration !== null) ?? null
}

/**
 * Films joined from several clips or with a variable frame rate carry missing, equal or swapped
 * times. Every frame keeps its place, because clips count decoded frames; only the times are
 * filled in, put in order and moved apart. Healthy times come back unchanged.
 */
function increasingSampleTimes(
  times: readonly (bigint | null)[],
  usualDuration: bigint | null,
  shortestStep: bigint,
): bigint[] {
  const firstKnown = times.findIndex(time => time !== null)
  if (firstKnown < 0) throw invalidSampleTiming()
  const filled: bigint[] = []
  for (const [index, time] of times.entries()) {
    if (time !== null) {
      filled.push(time)
      continue
    }
    if (usualDuration === null) throw invalidSampleTiming()
    filled.push(
      index < firstKnown
        ? times[firstKnown]! - usualDuration * BigInt(firstKnown - index)
        : filled[index - 1]! + usualDuration,
    )
  }
  const ordered = filled.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  for (let index = 1; index < ordered.length; index += 1) {
    const earliest = ordered[index - 1]! + shortestStep
    if (ordered[index]! < earliest) ordered[index] = earliest
  }
  return ordered
}

export function probeSamples(
  frames: readonly FfprobeFrame[],
  streamEndPtsExclusive?: bigint,
  timeBase: Rational = { num: 1n, den: 1n },
) {
  const videoFrames = frames.filter(frame => frame.media_type === 'video')
  if (videoFrames.length === 0) {
    throw deterministicProbeError('NO_VIDEO_SAMPLES', 'Finalized media has no video samples.')
  }
  if (
    videoFrames.some(
      frame => frame.key_frame !== undefined && frame.key_frame !== 0 && frame.key_frame !== 1,
    )
  )
    throw invalidSampleTiming()

  const shortestStep = shortestStepPts(timeBase)
  const packetDurations = videoFrames.map(frame =>
    frame.pkt_duration !== undefined && POSITIVE_DECIMAL.test(frame.pkt_duration)
      ? BigInt(frame.pkt_duration)
      : null,
  )
  const reportedTimes = videoFrames.map(frame =>
    frame.pts !== undefined && SIGNED_DECIMAL.test(frame.pts) ? BigInt(frame.pts) : null,
  )
  const usualDuration = usualFrameDurationPts(reportedTimes, packetDurations)
  const times = increasingSampleTimes(reportedTimes, usualDuration, shortestStep)

  // The container's own end can lie at or before the start of the last frame when the distance
  // between frames varies, so it only counts when it leaves that frame a real length.
  const lastTime = times.at(-1)!
  const lastDuration = [
    packetDurations.at(-1)!,
    streamEndPtsExclusive === undefined ? null : streamEndPtsExclusive - lastTime,
    usualDuration,
  ].find(duration => duration !== null && duration >= shortestStep)
  if (lastDuration === undefined || lastDuration === null) throw invalidSampleTiming()

  return videoFrames.map((frame, index) => ({
    sourcePts: times[index]!,
    durationPts: index + 1 < times.length ? times[index + 1]! - times[index]! : lastDuration,
    keyframe: frame.key_frame === 1,
  }))
}

/**
 * Pair fMP4 moof/mdat byte ranges with video GOP timing. A mismatched layout
 * remains playable as one physical extent; it is never published as a corrupt
 * byte-range playlist.
 */
export function projectPlaybackFragments(
  source: ArtifactSourceBytes,
  samples: readonly ReturnType<typeof probeSamples>[number][],
  timeBase: Rational,
): readonly PlaybackFragmentProjection[] | undefined {
  const ranges = source.mediaFragments
  if (!ranges?.length || samples.length === 0) return undefined
  return projectPlaybackFragmentRanges(
    ranges,
    BigInt(source.mediaBytes.byteLength),
    samples,
    timeBase,
  )
}

export function projectPlaybackFragmentRanges(
  ranges: readonly { byteOffset: bigint; byteLength: bigint }[],
  mediaByteLength: bigint,
  samples: readonly { sourcePts: bigint; durationPts: bigint; keyframe: boolean }[],
  timeBase: Rational,
): readonly PlaybackFragmentProjection[] | undefined {
  if (ranges.length === 0 || samples.length === 0 || mediaByteLength <= 0n) return undefined
  const keyframeIndexes = samples.flatMap((sample, index) => (sample.keyframe ? [index] : []))
  // The MP4 scanner already folds audio-only tails into the preceding video
  // fragment. Any disagreement between independent video fragments and
  // ffprobe keyframes is ambiguous and must fall back to the whole extent.
  if (keyframeIndexes[0] !== 0 || ranges.length !== keyframeIndexes.length) return undefined

  const originPts = samples[0]!.sourcePts
  const endPts = samples.at(-1)!.sourcePts + samples.at(-1)!.durationPts
  const projected = ranges.map((range, index) => {
    const startPts = samples[keyframeIndexes[index]!]!.sourcePts
    const nextIndex = keyframeIndexes[index + 1]
    const fragmentEndPts = nextIndex === undefined ? endPts : samples[nextIndex]!.sourcePts
    return {
      byteOffset: range.byteOffset,
      byteLength: range.byteLength,
      durationUs:
        rescalePtsToUs(fragmentEndPts - originPts, timeBase) -
        rescalePtsToUs(startPts - originPts, timeBase),
    }
  })
  let previousEnd = 0n
  for (const fragment of projected) {
    if (
      fragment.byteOffset < previousEnd ||
      fragment.byteLength <= 0n ||
      fragment.byteOffset + fragment.byteLength > mediaByteLength ||
      fragment.durationUs <= 0n
    ) {
      return undefined
    }
    previousEnd = fragment.byteOffset + fragment.byteLength
  }
  return projected
}

function artifactReservation(
  bucket: string,
  captureSessionId: string,
  ingestKey: string,
  kind: ArtifactKind,
) {
  return {
    kind,
    location: planObjectLocation(bucket, captureSessionId, ingestKey, kind),
    contentType: kind === 'sample-index' ? ('application/json' as const) : ('video/mp4' as const),
    internalSchemaVersion: INTERNAL_MEDIA_SCHEMA_VERSION,
  }
}

function assertAuthoritativePlan(
  ingestKey: string,
  reservations: readonly ReturnType<typeof artifactReservation>[],
  authoritative: ReturnType<typeof buildArtifactPlan>,
): void {
  if (authoritative.idempotencyKey !== ingestKey) {
    throw new Error('Authoritative artifact identity conflicts with reservation.')
  }
  for (const reservation of reservations) {
    const artifact = authoritative.artifacts.find(candidate => candidate.kind === reservation.kind)
    if (
      !artifact ||
      artifact.location.bucket !== reservation.location.bucket ||
      artifact.location.key !== reservation.location.key ||
      artifact.contentType !== reservation.contentType ||
      artifact.internalSchemaVersion !== reservation.internalSchemaVersion
    )
      throw new Error('Authoritative artifact metadata conflicts with reservation.')
  }
}

export async function ingestEnvelope(
  envelopeValue: MediaIngestEnvelope,
  deps: HandlerDeps,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw signal.reason
  const envelope = MediaIngestEnvelopeSchema.parse(envelopeValue)
  const recording = await parseFinalizedRecording({
    spoolRoot: deps.spoolRoot,
    candidate: envelope.candidate,
    captureSessionId: envelope.captureSessionId,
    finalized: true,
  })
  const probe = deps.probe ?? runFfprobe
  const probeResult = await probe(recording.trustedPath, {
    timeoutMs: probeTimeoutMs(recording.byteLength),
    maxOutputBytes: PROBE_MAX_OUTPUT_BYTES,
    ...(signal ? { signal } : {}),
  })
  const samples = probeSamples(
    probeResult.frames,
    probeResult.streamEndPtsExclusive,
    probeResult.timeBase,
  )
  const source = await deps.source.read(recording, signal ? { signal } : {})
  const playbackFragments = projectPlaybackFragments(source, samples, probeResult.timeBase)

  const ingestKey = idempotencyKey(recording, sourceContentSha256(source))
  const reservations = (['init', 'media', 'sample-index'] as const).map(kind =>
    artifactReservation(deps.bucket, envelope.captureSessionId, ingestKey, kind),
  )
  const profile = await deps.profile(envelope.captureSessionId, {
    frameCount: BigInt(samples.length),
    timeBase: probeResult.timeBase,
    durationPts: samples.reduce((duration, sample) => duration + sample.durationPts, 0n),
  })
  const reservationInput: FinalizedSegmentReservationInput = {
    captureSessionId: envelope.captureSessionId,
    idempotencyKey: ingestKey,
    sourceIdentityHash: sourceIdentityHash(recording),
    newEpochId: envelope.epochCandidateId,
    programProfile: profile,
    sourceOrder: BigInt(envelope.sourceOrder),
    timeBase: probeResult.timeBase,
    samples,
    ...(playbackFragments ? { playbackFragments } : {}),
    sourceRestart: envelope.sourceRestart,
    timestampDiscontinuity: envelope.timestampDiscontinuity,
    ...(envelope.explicitGapBeforeUs === null
      ? {}
      : { explicitGapBeforeUs: BigInt(envelope.explicitGapBeforeUs) }),
    artifacts: reservations,
    extent: {
      sourceJobId: envelope.epochCandidateId,
      localPath: recording.sourceIdentity,
      finalizedAt: new Date(Number(recording.mtimeNs / 1_000_000n)),
    },
  }
  const reservation = await deps.repository.reserveUploading(reservationInput)
  const authoritative = buildArtifactPlan(deps.bucket, recording, source, reservation.sampleIndex)
  assertAuthoritativePlan(ingestKey, reservations, authoritative)

  const expected = metadataFor(authoritative.artifacts)
  await deps.repository.recordArtifactExpectations({
    reservation: reservation.reference,
    artifacts: expected,
    sampleIndexDocument: authoritative.sampleIndex,
  })
  // All object keys are immutable and independent once the reservation is
  // committed. Upload and verify them concurrently so a segment does not pay
  // six serial object-store round trips. Publication remains the single
  // atomic visibility boundary after every artifact has been verified.
  await Promise.all(authoritative.artifacts.map(artifact => deps.store.upload(artifact)))
  await Promise.all(expected.map(artifact => deps.store.verify(artifact)))
  await deps.repository.publishReady({
    reservation: reservation.reference,
    verifiedArtifacts: expected,
    extent: reservationInput.extent!,
  })
}
