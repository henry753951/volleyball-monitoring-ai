import { setTimeout as setTimeoutAsync } from 'node:timers/promises'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { ClaimedMediaSourceWork, SourceCompletion } from './source-work.js'
import type { YoutubeAuthSnapshot } from './youtube-auth.js'

type ProcessResult = { stderr: Buffer; stdout: Buffer }

export type MediaSourceProcessOptions = {
  importRoot: string
  ingestBaseUrl: string
  recordingRoot: string
  workRoot: string
  youtubeCookiesFile?: string
  youtubeCookiesFromBrowser?: string
  youtubeVodUseCookies?: boolean
  youtubeExtractorArgs: string
  youtubeFormat: string
  youtubeLiveFfmpegCommand?: string
  youtubeLiveExtractorArgs?: string
  youtubeLiveMaxConsecutiveFailures?: number
  youtubePotProviderUrl?: string
  youtubeVodExtractorArgs?: string
  youtubeVodFallbackExtractorArgs?: string
  youtubeVodFormat: string
  ytDlpCommand?: string
  ffmpegCommand?: string
  ffprobeCommand?: string
  recordingExtentSeconds?: number
  rtmpOfflineGraceSeconds?: number
  sourceOnline?: (captureSessionId: string) => Promise<boolean>
  youtubeAuthSnapshot?: () => Promise<YoutubeAuthSnapshot>
}

type MediaInput = {
  httpHeaders?: Record<string, string>
  httpChunkSize?: number
  mediaKind?: 'video' | 'audio' | 'other'
  url: string
}

const MEDIA_SEGMENT_DURATION_US = 2_000_000n
const DEFAULT_RECORDING_EXTENT_SECONDS = 15
const VOD_COMPLETION_MIN_TOLERANCE_US = 5_000_000n
const YOUTUBE_PREFLIGHT_RANGE_BYTES = 64 * 1024
const LIVE_RELAY_PROGRESS_TIMEOUT_MS = 20_000
const RTMP_SOURCE_POLL_MS = 500
/** An encoder may drop out in the middle of a match; ending the match is the operator's call. */
/** A person ends a match, not a lost line. Only a stream that nobody ever ended stops by itself. */
const DEFAULT_RTMP_OFFLINE_GRACE_SECONDS = 43_200
const LOCAL_CHECKPOINT_FILE = '.source-checkpoint-v1.json'
const LOCAL_PENDING_CHECKPOINT_FILE = '.source-checkpoint-v1.pending.json'

export type MediaSourceProcessObserver = {
  classified(value: Pick<SourceCompletion, 'sourceDurationUs' | 'sourceKind'>): Promise<void>
  retrying?(code: string): Promise<void>
  resumed(segmentIndex: number, captureTimeUs: bigint): Promise<void>
  resolved?(value: YoutubeResolutionMetadata): Promise<void>
}

export class MediaSourceProcessError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus?: number,
  ) {
    super(message)
    this.name = 'MediaSourceProcessError'
  }
}

export function shouldRetryYoutubeVodWithFallback(
  error: unknown,
  primaryExtractorArgs: string,
  fallbackExtractorArgs?: string,
): boolean {
  return (
    error instanceof MediaSourceProcessError &&
    (error.httpStatus === 403 || error.httpStatus === 410) &&
    Boolean(fallbackExtractorArgs && fallbackExtractorArgs !== primaryExtractorArgs)
  )
}

function abortError(): Error {
  return new DOMException('The media source was stopped', 'AbortError')
}

function boundedMessage(value: Buffer): string {
  return value
    .subarray(Math.max(0, value.length - 1_024))
    .toString('utf8')
    .replace(/[\r\n]+/g, ' ')
    .trim()
}

export function latestFfmpegProgressUs(value: string): bigint | null {
  let latest: bigint | null = null
  for (const match of value.matchAll(/^out_time_us=(\d+)$/gm)) latest = BigInt(match[1]!)
  return latest
}

async function runProcess(
  command: string,
  args: string[],
  signal: AbortSignal,
  maxOutputBytes = 16 * 1024 * 1024,
  mediaProgressTimeoutMs = 0,
): Promise<ProcessResult> {
  if (signal.aborted) throw abortError()
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const stdout: Buffer[] = []
  const stderr: Buffer[] = []
  let outputBytes = 0
  let mediaProgressTimer: ReturnType<typeof setTimeout> | null = null
  let mediaProgressText = ''
  let mediaProgressUs = -1n
  let mediaStalled = false
  const armMediaProgressTimer = () => {
    if (mediaProgressTimer) clearTimeout(mediaProgressTimer)
    if (mediaProgressTimeoutMs <= 0) return
    mediaProgressTimer = setTimeout(() => {
      mediaStalled = true
      child.kill('SIGKILL')
    }, mediaProgressTimeoutMs)
  }
  const collect = (target: Buffer[], chunk: Buffer) => {
    outputBytes += chunk.length
    if (outputBytes > maxOutputBytes) child.kill('SIGKILL')
    else target.push(chunk)
  }
  child.stdout?.on('data', chunk => {
    const value = Buffer.from(chunk)
    if (mediaProgressTimeoutMs <= 0) {
      collect(stdout, value)
      return
    }
    mediaProgressText = `${mediaProgressText}${value.toString('utf8')}`.slice(-4_096)
    const progressUs = latestFfmpegProgressUs(mediaProgressText)
    if (progressUs !== null && progressUs > mediaProgressUs) {
      mediaProgressUs = progressUs
      armMediaProgressTimer()
    }
  })
  child.stderr?.on('data', chunk => collect(stderr, Buffer.from(chunk)))
  armMediaProgressTimer()
  const abort = () => child.kill('SIGTERM')
  signal.addEventListener('abort', abort, { once: true })
  try {
    const code = await new Promise<number>((resolvePromise, reject) => {
      child.once('error', reject)
      child.once('close', value => resolvePromise(value ?? -1))
    })
    if (signal.aborted) throw abortError()
    const result = { stderr: Buffer.concat(stderr), stdout: Buffer.concat(stdout) }
    if (mediaStalled)
      throw new MediaSourceProcessError(
        'MEDIA_SOURCE_STALLED',
        `Media source made no timestamp progress for ${mediaProgressTimeoutMs} ms`,
      )
    if (outputBytes > maxOutputBytes)
      throw new MediaSourceProcessError(
        'PROCESS_OUTPUT_LIMIT',
        'Media command produced too much output',
      )
    if (code !== 0)
      throw new MediaSourceProcessError(
        'MEDIA_COMMAND_FAILED',
        boundedMessage(result.stderr) || `Media command exited ${code}`,
      )
    return result
  } finally {
    if (mediaProgressTimer) clearTimeout(mediaProgressTimer)
    signal.removeEventListener('abort', abort)
  }
}

function safeChild(rootValue: string, childValue: string): string {
  const root = resolve(rootValue)
  const target = isAbsolute(childValue) ? resolve(childValue) : resolve(root, childValue)
  const relation = relative(root, target)
  if (!relation || relation.startsWith('..') || isAbsolute(relation))
    throw new MediaSourceProcessError(
      'INVALID_MEDIA_PATH',
      'Media path escapes its configured root',
    )
  return target
}

export function recordingExtentSeconds(options: MediaSourceProcessOptions): number {
  const value = options.recordingExtentSeconds ?? DEFAULT_RECORDING_EXTENT_SECONDS
  if (!Number.isInteger(value) || value < 15 || value > 300) {
    throw new MediaSourceProcessError(
      'INVALID_RECORDING_EXTENT',
      'Recording extent must be an integer between 15 and 300 seconds',
    )
  }
  return value
}

export function recordingExtentFilename(base: Date, captureStartUs: bigint): string {
  if (!Number.isFinite(base.getTime()) || captureStartUs < 0n) {
    throw new MediaSourceProcessError('INVALID_RECORDING_TIME', 'Recording time is invalid')
  }
  const timestampUs = BigInt(base.getTime()) * 1_000n + captureStartUs
  const value = new Date(Number(timestampUs / 1_000n))
  const date = value.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')
  const micros = timestampUs % 1_000_000n
  return `${date}-${micros.toString().padStart(6, '0')}.mp4`
}

export type SegmentListTiming = {
  startUs: bigint
  endUs: bigint
}

export function segmentListTiming(content: string, segmentName: string): SegmentListTiming | null {
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim()) continue
    const fields = line.split(',')
    if (fields.length < 3) continue
    const end = Number(fields.pop()!)
    const start = Number(fields.pop()!)
    const rawPath = fields.join(',').trim().replace(/^"|"$/g, '').replaceAll('\\', '/')
    if (!rawPath.endsWith(`/${segmentName}`) && rawPath !== segmentName) continue
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null
    return {
      startUs: BigInt(Math.round(start * 1_000_000)),
      endUs: BigInt(Math.round(end * 1_000_000)),
    }
  }
  return null
}

async function readSegmentTiming(
  listPath: string,
  segmentName: string,
): Promise<SegmentListTiming | null> {
  const content = await readFile(listPath, 'utf8').catch(() => '')
  return segmentListTiming(content, segmentName)
}

type LocalRecordingCheckpoint = {
  schemaVersion: 1
  segmentIndex: number
  captureTimeUs: string
  targetName: string
}

function parseLocalCheckpoint(value: unknown): LocalRecordingCheckpoint | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const candidate = value as Record<string, unknown>
  if (
    candidate.schemaVersion !== 1 ||
    !Number.isSafeInteger(candidate.segmentIndex) ||
    Number(candidate.segmentIndex) < 1 ||
    typeof candidate.captureTimeUs !== 'string' ||
    !/^[1-9][0-9]*$/.test(candidate.captureTimeUs) ||
    typeof candidate.targetName !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{6}\.mp4$/.test(candidate.targetName)
  ) {
    return null
  }
  return candidate as LocalRecordingCheckpoint
}

async function readLocalCheckpoint(path: string): Promise<LocalRecordingCheckpoint | null> {
  try {
    const checkpoint = parseLocalCheckpoint(JSON.parse(await readFile(path, 'utf8')))
    if (!checkpoint) throw new Error('invalid checkpoint payload')
    return checkpoint
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new MediaSourceProcessError(
      'MEDIA_CHECKPOINT_INVALID',
      'Recording checkpoint is unreadable',
    )
  }
}

async function writeJsonAtomic(path: string, value: LocalRecordingCheckpoint): Promise<void> {
  const temporary = `${path}.tmp`
  await writeFile(temporary, `${JSON.stringify(value)}\n`, { flag: 'w' })
  await rename(temporary, path)
}

async function recoverLocalCheckpoint(
  destination: string,
): Promise<LocalRecordingCheckpoint | null> {
  const checkpointPath = join(destination, LOCAL_CHECKPOINT_FILE)
  const pendingPath = join(destination, LOCAL_PENDING_CHECKPOINT_FILE)
  let committed = await readLocalCheckpoint(checkpointPath)
  const pending = await readLocalCheckpoint(pendingPath)
  if (!pending) return committed
  const target = join(destination, pending.targetName)
  const metadata = await stat(target).catch(() => null)
  if (metadata?.isFile() && metadata.size > 0) {
    if (
      committed &&
      (pending.segmentIndex < committed.segmentIndex ||
        BigInt(pending.captureTimeUs) < BigInt(committed.captureTimeUs))
    ) {
      throw new MediaSourceProcessError(
        'MEDIA_CHECKPOINT_CONFLICT',
        'Pending recording checkpoint regresses committed progress',
      )
    }
    await writeJsonAtomic(checkpointPath, pending)
    committed = pending
  }
  await rm(pendingPath, { force: true })
  return committed
}

function mergeCheckpoint(
  work: ClaimedMediaSourceWork,
  local: LocalRecordingCheckpoint | null,
): { segmentIndex: number; captureTimeUs: bigint } {
  if (!local) {
    return {
      segmentIndex: work.resumeSegmentIndex,
      captureTimeUs: work.resumeCaptureTimeUs,
    }
  }
  const localCaptureTimeUs = BigInt(local.captureTimeUs)
  const localAhead =
    local.segmentIndex >= work.resumeSegmentIndex && localCaptureTimeUs >= work.resumeCaptureTimeUs
  const databaseAhead =
    local.segmentIndex <= work.resumeSegmentIndex && localCaptureTimeUs <= work.resumeCaptureTimeUs
  if (!localAhead && !databaseAhead) {
    throw new MediaSourceProcessError(
      'MEDIA_CHECKPOINT_CONFLICT',
      'Recording checkpoint and database progress disagree',
    )
  }
  return localAhead
    ? { segmentIndex: local.segmentIndex, captureTimeUs: localCaptureTimeUs }
    : { segmentIndex: work.resumeSegmentIndex, captureTimeUs: work.resumeCaptureTimeUs }
}

async function probeFile(
  path: string,
  options: MediaSourceProcessOptions,
  signal: AbortSignal,
): Promise<{ codec: string; durationUs: bigint | null }> {
  const result = await runProcess(
    options.ffprobeCommand ?? 'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name:format=duration',
      '-of',
      'json',
      path,
    ],
    signal,
  )
  const value = JSON.parse(result.stdout.toString('utf8')) as {
    format?: { duration?: string }
    streams?: Array<{ codec_name?: string }>
  }
  const seconds = Number(value.format?.duration)
  return {
    codec: value.streams?.[0]?.codec_name?.toLowerCase() ?? '',
    durationUs:
      Number.isFinite(seconds) && seconds > 0 ? BigInt(Math.round(seconds * 1_000_000)) : null,
  }
}

async function waitForChild(child: ChildProcess): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    child.once('error', reject)
    child.once('close', code => resolvePromise(code ?? -1))
  })
}

export function buildMediaInputArgs(
  input: MediaInput,
  realtime: boolean,
  seekSeconds: number,
): string[] {
  const headers = Object.entries(input.httpHeaders ?? {})
    .map(([name, value]) => `${name}: ${value}\r\n`)
    .join('')
  const chunkSize = input.httpChunkSize
  return [
    ...(seekSeconds > 0 ? ['-ss', seekSeconds.toFixed(6)] : []),
    ...(chunkSize
      ? [
          '-request_size',
          String(chunkSize),
          '-initial_request_size',
          String(chunkSize),
          '-multiple_requests',
          '1',
          '-short_seek_size',
          String(chunkSize),
        ]
      : []),
    ...(headers ? ['-headers', headers] : []),
    ...(realtime ? ['-re'] : []),
    '-i',
    input.url,
  ]
}

export function youtubeLiveFfmpegCommand(
  options: Pick<MediaSourceProcessOptions, 'ffmpegCommand' | 'youtubeLiveFfmpegCommand'>,
): string {
  return options.youtubeLiveFfmpegCommand ?? options.ffmpegCommand ?? 'ffmpeg'
}

export function vodCompletionToleranceUs(segmentDurationUs = MEDIA_SEGMENT_DURATION_US): bigint {
  const twoSegmentsUs = segmentDurationUs * 2n
  return twoSegmentsUs > VOD_COMPLETION_MIN_TOLERANCE_US
    ? twoSegmentsUs
    : VOD_COMPLETION_MIN_TOLERANCE_US
}

export function reachedExpectedMediaEnd(
  publishedCaptureTimeUs: bigint,
  expectedDurationUs: bigint | null,
  segmentDurationUs = MEDIA_SEGMENT_DURATION_US,
): boolean {
  return (
    expectedDurationUs === null ||
    publishedCaptureTimeUs + vodCompletionToleranceUs(segmentDurationUs) >= expectedDurationUs
  )
}

async function segmentInputs(
  work: ClaimedMediaSourceWork,
  inputs: readonly MediaInput[],
  options: MediaSourceProcessOptions,
  observer: MediaSourceProcessObserver,
  signal: AbortSignal,
  codec: string,
  expectedDurationUs: bigint | null = null,
  realtime = false,
): Promise<number> {
  if (inputs.length < 1 || inputs.length > 2)
    throw new MediaSourceProcessError(
      'YOUTUBE_INPUT_COUNT',
      'Media source returned an unsupported input layout',
    )
  const destination = safeChild(options.recordingRoot, work.ingestPath)
  // Keep staging on the recording filesystem. A finalized extent can then be
  // published with one atomic rename instead of a full cross-directory copy.
  const workspace = safeChild(destination, `.source-work/${work.id}`)
  const segments = join(workspace, 'segments')
  const segmentList = join(workspace, 'segments.csv')
  await mkdir(destination, { recursive: true })
  const localCheckpoint = await recoverLocalCheckpoint(destination)
  const resume = mergeCheckpoint(work, localCheckpoint)
  if (
    resume.segmentIndex > work.resumeSegmentIndex ||
    resume.captureTimeUs > work.resumeCaptureTimeUs
  ) {
    await observer.resumed(resume.segmentIndex, resume.captureTimeUs)
  }
  if (
    resume.segmentIndex > 0 &&
    expectedDurationUs !== null &&
    reachedExpectedMediaEnd(resume.captureTimeUs, expectedDurationUs)
  ) {
    return resume.segmentIndex
  }
  await rm(workspace, { force: true, recursive: true })
  await mkdir(segments, { recursive: true })
  let published = resume.segmentIndex
  const startPublished = published
  let publishedCaptureTimeUs = resume.captureTimeUs
  // Keep the base checkpoint immutable for this ffmpeg invocation. The runtime
  // observer updates the shared work object after every durable segment; using
  // that mutable value below would repeatedly add each relative segment end.
  const resumeCaptureTimeUs = resume.captureTimeUs
  const seekSeconds = Number(resumeCaptureTimeUs) / 1_000_000
  const extentSeconds = recordingExtentSeconds(options)
  const videoCodec =
    codec === 'h264' || codec.startsWith('avc')
      ? ['-c:v', 'copy']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p']
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'warning']
  for (const input of inputs) args.push(...buildMediaInputArgs(input, realtime, seekSeconds))
  args.push(
    '-map',
    '0:v:0',
    '-map',
    inputs.length === 1 ? '0:a:0?' : '1:a:0',
    ...videoCodec,
    '-c:a',
    'aac',
    '-f',
    'segment',
    '-segment_time',
    String(extentSeconds),
    '-reset_timestamps',
    '1',
    '-segment_format',
    'mp4',
    '-segment_format_options',
    'movflags=+frag_keyframe+empty_moov+default_base_moof',
    '-segment_list',
    segmentList,
    '-segment_list_type',
    'csv',
    '-segment_start_number',
    String(published),
    join(segments, 'segment-%09d.mp4'),
  )
  const child = spawn(options.ffmpegCommand ?? 'ffmpeg', args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  })
  let stderrTail = Buffer.alloc(0)
  child.stderr?.on('data', chunk => {
    stderrTail = Buffer.concat([stderrTail, Buffer.from(chunk)]).subarray(-16 * 1024)
  })
  const abort = () => child.kill('SIGTERM')
  signal.addEventListener('abort', abort, { once: true })
  let returnCode: number | null = null
  let processError: unknown = null
  const closed = waitForChild(child)
    .then(code => {
      returnCode = code
      return code
    })
    .catch(error => {
      processError = error
      returnCode = -1
      return -1
    })
  const publishNext = async (): Promise<boolean> => {
    if (signal.aborted) return false
    const name = `segment-${String(published).padStart(9, '0')}.mp4`
    const timing = await readSegmentTiming(segmentList, name)
    if (!timing) return false
    const source = join(segments, name)
    const metadata = await stat(source).catch(() => null)
    if (!metadata?.isFile() || metadata.size <= 0) return false
    const absoluteStartUs = resumeCaptureTimeUs + timing.startUs
    const absoluteEndUs = resumeCaptureTimeUs + timing.endUs
    const targetName = recordingExtentFilename(work.segmentBaseAt, absoluteStartUs)
    const target = join(destination, targetName)
    const targetMetadata = await stat(target).catch(() => null)
    if (targetMetadata) {
      throw new MediaSourceProcessError(
        'MEDIA_EXTENT_COLLISION',
        `Recording extent ${targetName} already exists`,
      )
    }
    const checkpoint: LocalRecordingCheckpoint = {
      schemaVersion: 1,
      segmentIndex: published + 1,
      captureTimeUs: absoluteEndUs.toString(),
      targetName,
    }
    const pendingPath = join(destination, LOCAL_PENDING_CHECKPOINT_FILE)
    await writeJsonAtomic(pendingPath, checkpoint)
    await rename(source, target)
    await writeJsonAtomic(join(destination, LOCAL_CHECKPOINT_FILE), checkpoint)
    await rm(pendingPath, { force: true })
    published = checkpoint.segmentIndex
    publishedCaptureTimeUs = absoluteEndUs
    await observer.resumed(published, publishedCaptureTimeUs)
    return true
  }
  try {
    while (returnCode === null) {
      while (await publishNext()) continue
      await new Promise(resolvePromise => setTimeout(resolvePromise, 100))
    }
    const code = await closed
    if (processError) throw processError
    while (await publishNext()) continue
    if (signal.aborted) throw abortError()
    if (code !== 0)
      throw new MediaSourceProcessError(
        'MEDIA_SEGMENT_FAILED',
        boundedMessage(stderrTail) || `ffmpeg exited ${code}`,
      )
    if (published === startPublished)
      throw new MediaSourceProcessError('MEDIA_EMPTY', 'Media source produced no segments')
    if (!reachedExpectedMediaEnd(publishedCaptureTimeUs, expectedDurationUs))
      throw new MediaSourceProcessError(
        'MEDIA_SOURCE_INCOMPLETE',
        `Media source stopped at ${publishedCaptureTimeUs} before ${expectedDurationUs}`,
      )
    return published
  } finally {
    signal.removeEventListener('abort', abort)
    await rm(workspace, { force: true, recursive: true }).catch(() => undefined)
  }
}

async function segmentFile(
  work: ClaimedMediaSourceWork,
  mediaPath: string,
  options: MediaSourceProcessOptions,
  observer: MediaSourceProcessObserver,
  signal: AbortSignal,
  codec: string,
  expectedDurationUs: bigint | null,
): Promise<number> {
  return segmentInputs(
    work,
    [{ url: mediaPath }],
    options,
    observer,
    signal,
    codec,
    expectedDurationUs,
  )
}

type YoutubeMetadata = {
  acodec?: string
  available_at?: number | null
  duration?: number | string | null
  is_live?: boolean
  live_status?: string
  requested_formats?: Array<{
    available_at?: number | null
    format_id?: string
    acodec?: string
    downloader_options?: { http_chunk_size?: number | string }
    http_headers?: Record<string, string>
    url?: string
    vcodec?: string
  }>
  downloader_options?: { http_chunk_size?: number | string }
  http_headers?: Record<string, string>
  url?: string
  vcodec?: string
  format_id?: string
}

export type YoutubeRangeProbe = {
  kind: 'video' | 'audio' | 'other'
  offsetBytes: number
  chunkSizeBytes: number | null
  status: number | null
}

export type YoutubePreflightMetadata = {
  result: 'passed' | 'rejected'
  ranges: YoutubeRangeProbe[]
}

export type YoutubeResolutionSnapshot = {
  cookieRevision: string | null
  cookieReadAt: string | null
  resolverStartedAt: string
  resolverFinishedAt: string
  playerClient: string | null
  selectedFormatIds: string[]
  httpChunkSize: number | null
  preflight?: YoutubePreflightMetadata
  failureCode?: string
}

export type YoutubeResolutionMetadata = YoutubeResolutionSnapshot & {
  resolutionHistory?: YoutubeResolutionSnapshot[]
}

const LONGEST_YOUTUBE_WAIT_MS = 60_000

/** YouTube answers 403 to whoever uses an address before the moment it names, a few seconds later. */
export function youtubeWaitMs(
  metadata: Pick<YoutubeMetadata, 'available_at' | 'requested_formats'>,
  now: number,
): number {
  const moments = [metadata, ...(metadata.requested_formats ?? [])].map(
    format => (format.available_at ?? 0) * 1_000,
  )
  return Math.min(LONGEST_YOUTUBE_WAIT_MS, Math.max(0, Math.max(...moments) - now))
}

function youtubeDuration(metadata: YoutubeMetadata): bigint | null {
  const seconds = Number(metadata.duration)
  return Number.isFinite(seconds) && seconds > 0 ? BigInt(Math.round(seconds * 1_000_000)) : null
}

function youtubeIsLive(metadata: YoutubeMetadata): boolean {
  return (
    metadata.is_live === true || ['is_live', 'is_upcoming'].includes(metadata.live_status ?? '')
  )
}

export function classifyYoutubeSource(metadata: {
  is_live?: boolean
  live_status?: string
}): 'youtube_live' | 'youtube_vod' {
  return youtubeIsLive(metadata) ? 'youtube_live' : 'youtube_vod'
}

function youtubeArguments(
  options: MediaSourceProcessOptions,
  extractorArgs: string,
  includeCookies = true,
): string[] {
  return [
    '--no-playlist',
    '--no-progress',
    '--no-warnings',
    ...(includeCookies && options.youtubeCookiesFromBrowser
      ? ['--cookies-from-browser', options.youtubeCookiesFromBrowser]
      : includeCookies && options.youtubeCookiesFile
        ? ['--cookies', options.youtubeCookiesFile]
        : []),
    '--extractor-args',
    extractorArgs,
    ...(options.youtubePotProviderUrl
      ? ['--extractor-args', `youtubepot-bgutilhttp:base_url=${options.youtubePotProviderUrl}`]
      : []),
  ]
}

export function buildYoutubeProbeArgs(url: string, options: MediaSourceProcessOptions): string[] {
  return buildYoutubeProbeArgsForFormat(
    url,
    options,
    options.youtubeFormat,
    options.youtubeLiveExtractorArgs ?? options.youtubeExtractorArgs,
    true,
  )
}

export function buildYoutubeVodProbeArgs(
  url: string,
  options: MediaSourceProcessOptions,
  extractorArgs = options.youtubeVodExtractorArgs ?? options.youtubeExtractorArgs,
): string[] {
  return buildYoutubeProbeArgsForFormat(
    url,
    options,
    options.youtubeVodFormat,
    extractorArgs,
    options.youtubeVodUseCookies ?? false,
  )
}

function buildYoutubeProbeArgsForFormat(
  url: string,
  options: MediaSourceProcessOptions,
  format: string,
  extractorArgs: string,
  includeCookies: boolean,
): string[] {
  return [
    '--dump-single-json',
    ...youtubeArguments(options, extractorArgs, includeCookies),
    '--format',
    format,
    url,
  ]
}

async function probeYoutube(
  url: string,
  options: MediaSourceProcessOptions,
  signal: AbortSignal,
  format: 'live' | 'vod' = 'live',
  extractorArgsOverride?: string,
): Promise<YoutubeMetadata> {
  const args =
    format === 'vod'
      ? buildYoutubeVodProbeArgs(
          url,
          options,
          extractorArgsOverride ?? options.youtubeVodExtractorArgs ?? options.youtubeExtractorArgs,
        )
      : buildYoutubeProbeArgs(url, options)
  try {
    const result = await runProcess(options.ytDlpCommand ?? 'yt-dlp', args, signal)
    const metadata = JSON.parse(result.stdout.toString('utf8')) as YoutubeMetadata
    await setTimeoutAsync(youtubeWaitMs(metadata, Date.now()), undefined, { signal })
    return metadata
  } catch (error) {
    // yt-dlp exits with an error for a scheduled broadcast instead of describing it.
    if (error instanceof Error && /live event will begin|premieres in/i.test(error.message))
      throw new MediaSourceProcessError(
        'YOUTUBE_UPCOMING',
        'YouTube live stream has not started yet',
      )
    throw error
  }
}

export function youtubePlayerClient(extractorArgs: string): string | null {
  const youtubeArgs =
    extractorArgs
      .split(';')
      .map(value => value.trim())
      .find(value => value.startsWith('youtube:'))
      ?.slice('youtube:'.length) ?? extractorArgs
  const match = youtubeArgs.match(/(?:^|,)player_client=([^,;]+)/)
  return match?.[1] ?? null
}

async function notifyYoutubeResolution(
  observer: MediaSourceProcessObserver,
  options: MediaSourceProcessOptions,
  metadata: YoutubeMetadata,
  extractorArgs: string,
  startedAt: string,
  persist = true,
): Promise<YoutubeResolutionMetadata> {
  const snapshot = await options.youtubeAuthSnapshot?.()
  const formats =
    metadata.requested_formats
      ?.map(value => value.format_id)
      .filter((value): value is string => Boolean(value)) ??
    (metadata.format_id ? [metadata.format_id] : [])
  const resolution: YoutubeResolutionMetadata = {
    cookieRevision: snapshot?.revision ?? null,
    cookieReadAt: snapshot?.lastReadAt ?? null,
    resolverStartedAt: startedAt,
    resolverFinishedAt: new Date().toISOString(),
    playerClient: youtubePlayerClient(extractorArgs),
    selectedFormatIds: formats,
    httpChunkSize: null,
  }
  if (persist) await observer.resolved?.(resolution)
  return resolution
}

function youtubeVideoCodec(metadata: YoutubeMetadata): string {
  return (
    metadata.requested_formats?.find(format => format.vcodec && format.vcodec !== 'none')?.vcodec ??
    metadata.vcodec ??
    ''
  ).toLowerCase()
}

function youtubeInputs(metadata: YoutubeMetadata): MediaInput[] {
  const selected = metadata.requested_formats?.length ? metadata.requested_formats : [metadata]
  return selected.map(input => {
    if (!input.url || !/^https?:\/\//.test(input.url))
      throw new MediaSourceProcessError(
        'YOUTUBE_INPUT_MISSING',
        'YouTube did not provide a playable input URL',
      )
    const chunkSize = Number(input.downloader_options?.http_chunk_size)
    const mediaKind =
      input.vcodec && input.vcodec !== 'none' ? 'video' : input.acodec ? 'audio' : 'other'
    return {
      ...(input.http_headers ? { httpHeaders: input.http_headers } : {}),
      ...(Number.isSafeInteger(chunkSize) && chunkSize > 0 ? { httpChunkSize: chunkSize } : {}),
      mediaKind,
      url: input.url,
    }
  })
}

function preflightFailureCode(error: unknown, phase: 'primary' | 'fallback'): string | undefined {
  if (!(error instanceof MediaSourceProcessError)) return undefined
  if (error.httpStatus !== 403 && error.httpStatus !== 410) return undefined
  return phase === 'primary' ? 'YOUTUBE_PRIMARY_GVS_REJECTED' : 'YOUTUBE_FALLBACK_GVS_REJECTED'
}

function rangeProbeErrorCode(error: unknown, phase: 'primary' | 'fallback'): string {
  return (
    preflightFailureCode(error, phase) ??
    (phase === 'primary' ? 'BAD_SOURCE_URL' : 'YOUTUBE_FALLBACK_NOT_EMBEDDABLE')
  )
}

export function classifyYoutubeVodPreflightFailure(
  error: unknown,
  phase: 'primary' | 'fallback',
): string {
  return rangeProbeErrorCode(error, phase)
}

export async function preflightYoutubeInput(
  input: MediaInput,
  signal: AbortSignal,
  request: typeof fetch = fetch,
  onProbe?: (probe: YoutubeRangeProbe) => void,
): Promise<MediaInput> {
  if (!input.httpChunkSize) return input
  const rangeStarts = [0, input.httpChunkSize]
  let firstFailure: MediaSourceProcessError | null = null
  for (const start of rangeStarts) {
    const headers = new Headers(input.httpHeaders)
    headers.set('accept-encoding', 'identity')
    headers.set('range', `bytes=${start}-${start + YOUTUBE_PREFLIGHT_RANGE_BYTES - 1}`)
    let response: Response
    try {
      response = await request(input.url, { headers, redirect: 'follow', signal })
    } catch (error) {
      if (signal.aborted) throw error
      onProbe?.({
        kind: input.mediaKind ?? 'other',
        offsetBytes: start,
        chunkSizeBytes: input.httpChunkSize ?? null,
        status: null,
      })
      firstFailure ??= new MediaSourceProcessError(
        'BAD_SOURCE_URL',
        `YouTube media URL failed bounded range preflight at offset ${start}`,
      )
      continue
    }
    await response.body?.cancel().catch(() => undefined)
    onProbe?.({
      kind: input.mediaKind ?? 'other',
      offsetBytes: start,
      chunkSizeBytes: input.httpChunkSize ?? null,
      status: response.status,
    })
    if (response.status !== 206)
      firstFailure ??= new MediaSourceProcessError(
        'BAD_SOURCE_URL',
        `YouTube media URL returned HTTP ${response.status} during bounded range preflight at offset ${start}`,
        response.status,
      )
  }
  if (firstFailure) throw firstFailure
  return input
}

export function nextLiveRelayFailureCount(
  previousFailures: number,
  previousRecordingCount: number,
  currentRecordingCount: number,
): number {
  if (
    ![previousFailures, previousRecordingCount, currentRecordingCount].every(Number.isSafeInteger)
  ) {
    throw new TypeError('live relay progress counters must be safe integers')
  }
  if (previousFailures < 0 || previousRecordingCount < 0 || currentRecordingCount < 0) {
    throw new TypeError('live relay progress counters must be non-negative')
  }
  return currentRecordingCount > previousRecordingCount ? 0 : previousFailures + 1
}

async function stableRecordingCount(root: string, signal: AbortSignal): Promise<number>
async function stableRecordingCount(
  root: string,
  signal: AbortSignal,
  sourceRemainedOffline: () => Promise<boolean>,
): Promise<number | null>
async function stableRecordingCount(
  root: string,
  signal: AbortSignal,
  sourceRemainedOffline?: () => Promise<boolean>,
): Promise<number | null> {
  let previous = ''
  let stable = 0
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (sourceRemainedOffline && !(await sourceRemainedOffline())) return null
    const files = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter(
      entry => entry.isFile() && entry.name.endsWith('.mp4'),
    )
    const snapshot = (
      await Promise.all(
        files.map(async entry => {
          const metadata = await stat(join(root, entry.name))
          return `${entry.name}:${metadata.size}`
        }),
      )
    )
      .sort()
      .join('|')
    stable = snapshot && snapshot === previous ? stable + 1 : 0
    if (stable >= 3) {
      if (sourceRemainedOffline && !(await sourceRemainedOffline())) return null
      return files.length
    }
    previous = snapshot
    if (signal.aborted && stable >= 1) return files.length
    await new Promise(resolvePromise => setTimeout(resolvePromise, 1_000))
  }
  throw new MediaSourceProcessError(
    'RECORDING_NOT_QUIESCENT',
    'Recording output did not become stable',
  )
}

export async function rtmpSourceRemainedOffline(
  sourceOnline: MediaSourceProcessOptions['sourceOnline'],
  captureSessionId: string,
): Promise<boolean> {
  return sourceOnline ? !(await sourceOnline(captureSessionId)) : true
}

async function waitForRtmpRecording(
  work: ClaimedMediaSourceWork,
  options: MediaSourceProcessOptions,
  observer: MediaSourceProcessObserver,
  signal: AbortSignal,
): Promise<SourceCompletion> {
  const directory = safeChild(options.recordingRoot, work.ingestPath)
  await mkdir(directory, { recursive: true })
  const graceMs = (options.rtmpOfflineGraceSeconds ?? DEFAULT_RTMP_OFFLINE_GRACE_SECONDS) * 1_000
  // After a worker restart the encoder may already have come and gone.
  let sawSource = work.captureStatus === 'LIVE'
  let classified = false
  let offlineSince: number | null = null
  while (!signal.aborted) {
    const recordingCount = await countMediaSourceRecordings(options.recordingRoot, work.ingestPath)
    const hasOnlineProbe = Boolean(options.sourceOnline)
    const online = options.sourceOnline
      ? await options.sourceOnline(work.captureSessionId)
      : recordingCount > 0
    if (online || (!hasOnlineProbe && recordingCount > 0)) {
      // The stream monitor marks the break when the encoder drops. A second mark written
      // here would be later than the new recording and split the one after it.
      if (offlineSince !== null && !hasOnlineProbe)
        await writeSourceRestartMarker(options.recordingRoot, work.ingestPath)
      offlineSince = null
      sawSource = true
      if (!classified) {
        await observer.classified({ sourceDurationUs: null, sourceKind: 'rtmp' })
        classified = true
      }
    }
    if (sawSource && !online) {
      offlineSince ??= Date.now()
      if (Date.now() - offlineSince >= graceMs) {
        const expectedSegments = await stableRecordingCount(directory, signal, () =>
          rtmpSourceRemainedOffline(options.sourceOnline, work.captureSessionId),
        )
        if (expectedSegments === null) {
          offlineSince = null
          continue
        }
        return { expectedSegments, sourceDurationUs: null, sourceKind: 'rtmp' }
      }
    }
    await new Promise(resolvePromise => setTimeout(resolvePromise, RTMP_SOURCE_POLL_MS))
  }
  return {
    expectedSegments: await countMediaSourceRecordings(options.recordingRoot, work.ingestPath),
    sourceDurationUs: null,
    sourceKind: 'rtmp',
  }
}

export async function countMediaSourceRecordings(
  recordingRoot: string,
  ingestPath: string,
): Promise<number> {
  const directory = safeChild(recordingRoot, ingestPath)
  return (await readdir(directory, { withFileTypes: true }).catch(() => [])).filter(
    entry => entry.isFile() && entry.name.endsWith('.mp4'),
  ).length
}

export async function writeSourceRestartMarker(root: string, ingestPath: string): Promise<void> {
  const directory = safeChild(root, ingestPath)
  await mkdir(directory, { recursive: true })
  const timestamp = new Date()
    .toISOString()
    .replace('T', '_')
    .replaceAll(':', '-')
    .replace('Z', '000')
    .replace('.', '-')
  await writeFile(
    join(directory, `.source-restart-${timestamp}.marker`),
    '{"event":"source_offline"}',
    'utf8',
  )
}

export function createMediaSourceProcess(options: MediaSourceProcessOptions) {
  return async function runMediaSource(
    work: ClaimedMediaSourceWork,
    observer: MediaSourceProcessObserver,
    signal: AbortSignal,
  ): Promise<SourceCompletion> {
    if (work.sourceKind === 'local_mp4') {
      if (!work.importKey)
        throw new MediaSourceProcessError(
          'IMPORT_KEY_MISSING',
          'Local media work has no import key',
        )
      const path = safeChild(options.importRoot, work.importKey)
      const probe = await probeFile(path, options, signal)
      await observer.classified({ sourceDurationUs: probe.durationUs, sourceKind: 'local_mp4' })
      const count = await segmentFile(
        work,
        path,
        options,
        observer,
        signal,
        probe.codec,
        probe.durationUs,
      )
      return {
        expectedSegments: count,
        sourceDurationUs: probe.durationUs,
        sourceKind: 'local_mp4',
      }
    }

    if (work.sourceKind === 'rtmp') return waitForRtmpRecording(work, options, observer, signal)

    if (!work.sourceUrl)
      throw new MediaSourceProcessError(
        'SOURCE_URL_MISSING',
        'YouTube media work has no source URL',
      )
    const resolveYoutube = async (
      resolveFormat: 'live' | 'vod',
      extractorArgsOverride?: string,
      persistResolution = true,
    ) => {
      const resolverStartedAt = new Date().toISOString()
      const extractorArgs =
        resolveFormat === 'vod'
          ? (extractorArgsOverride ??
            options.youtubeVodExtractorArgs ??
            options.youtubeExtractorArgs)
          : (options.youtubeLiveExtractorArgs ?? options.youtubeExtractorArgs)
      const metadata = await probeYoutube(
        work.sourceUrl!,
        options,
        signal,
        resolveFormat,
        extractorArgsOverride,
      )
      const resolution = await notifyYoutubeResolution(
        observer,
        options,
        metadata,
        extractorArgs,
        resolverStartedAt,
        persistResolution,
      )
      return { metadata, resolution }
    }
    let metadata = (await resolveYoutube('live')).metadata
    let durationUs = youtubeDuration(metadata)
    if (classifyYoutubeSource(metadata) === 'youtube_vod') {
      // Resolve fresh progressive URLs for every attempt and segment those
      // inputs directly. Finalized fMP4 files become visible while the source
      // is still downloading; retry seeks from the persisted checkpoint.
      const primaryExtractorArgs = options.youtubeVodExtractorArgs ?? options.youtubeExtractorArgs
      let resolved = await resolveYoutube('vod', primaryExtractorArgs, false)
      metadata = resolved.metadata
      durationUs ??= youtubeDuration(metadata)
      const runVodPreflight = async (candidate: typeof resolved) => {
        const probes: YoutubeRangeProbe[] = []
        const inputs = youtubeInputs(candidate.metadata)
        try {
          const checked = await Promise.all(
            inputs.map(input =>
              preflightYoutubeInput(input, signal, fetch, probe => probes.push(probe)),
            ),
          )
          await observer.resolved?.({
            ...candidate.resolution,
            httpChunkSize: checked.find(input => input.httpChunkSize)?.httpChunkSize ?? null,
            preflight: { result: 'passed', ranges: probes },
          })
          return checked
        } catch (error) {
          await observer.resolved?.({
            ...candidate.resolution,
            httpChunkSize: inputs.find(input => input.httpChunkSize)?.httpChunkSize ?? null,
            preflight: { result: 'rejected', ranges: probes },
          })
          throw error
        }
      }
      let inputs: MediaInput[]
      try {
        inputs = await runVodPreflight(resolved)
      } catch (error) {
        const primaryFailureCode = rangeProbeErrorCode(error, 'primary')
        await observer.resolved?.({ ...resolved.resolution, failureCode: primaryFailureCode })
        const fallbackExtractorArgs = options.youtubeVodFallbackExtractorArgs
        if (!shouldRetryYoutubeVodWithFallback(error, primaryExtractorArgs, fallbackExtractorArgs))
          throw error
        try {
          resolved = await resolveYoutube('vod', fallbackExtractorArgs, false)
          metadata = resolved.metadata
          if (classifyYoutubeSource(metadata) !== 'youtube_vod')
            throw new MediaSourceProcessError(
              'YOUTUBE_FALLBACK_NOT_EMBEDDABLE',
              'YouTube VOD fallback resolved to a live source',
            )
        } catch (fallbackError) {
          if (signal.aborted) throw fallbackError
          throw new MediaSourceProcessError(
            'YOUTUBE_FALLBACK_NOT_EMBEDDABLE',
            `YouTube VOD fallback could not resolve an embeddable source: ${fallbackError instanceof Error ? fallbackError.message : 'unknown error'}`,
          )
        }
        durationUs ??= youtubeDuration(metadata)
        try {
          inputs = await runVodPreflight(resolved)
        } catch (fallbackError) {
          const fallbackCode = rangeProbeErrorCode(fallbackError, 'fallback')
          await observer.resolved?.({ ...resolved.resolution, failureCode: fallbackCode })
          if (fallbackCode === 'YOUTUBE_FALLBACK_GVS_REJECTED')
            throw new MediaSourceProcessError(
              fallbackCode,
              `YouTube VOD fallback GVS rejected its bounded range request (${fallbackError instanceof MediaSourceProcessError ? fallbackError.httpStatus : 'unknown'})`,
              fallbackError instanceof MediaSourceProcessError
                ? fallbackError.httpStatus
                : undefined,
            )
          throw new MediaSourceProcessError(
            'YOUTUBE_FALLBACK_NOT_EMBEDDABLE',
            `YouTube VOD fallback did not provide a playable input: ${fallbackError instanceof Error ? fallbackError.message : 'unknown error'}`,
          )
        }
      }
      await observer.classified({ sourceDurationUs: durationUs, sourceKind: 'youtube_vod' })
      const count = await segmentInputs(
        work,
        inputs,
        options,
        observer,
        signal,
        youtubeVideoCodec(metadata),
        durationUs,
      )
      return {
        expectedSegments: count,
        sourceDurationUs: durationUs,
        sourceKind: 'youtube_vod',
      }
    }

    if (metadata.live_status === 'is_upcoming') {
      throw new MediaSourceProcessError(
        'YOUTUBE_UPCOMING',
        'YouTube live stream has not started yet',
      )
    }
    await observer.classified({ sourceDurationUs: null, sourceKind: 'youtube_live' })
    if (work.attempts > 1) await writeSourceRestartMarker(options.recordingRoot, work.ingestPath)
    const maxConsecutiveFailures = options.youtubeLiveMaxConsecutiveFailures ?? 5
    if (!Number.isSafeInteger(maxConsecutiveFailures) || maxConsecutiveFailures < 1) {
      throw new TypeError('youtubeLiveMaxConsecutiveFailures must be a positive safe integer')
    }
    let recordingCount = await countMediaSourceRecordings(options.recordingRoot, work.ingestPath)
    let consecutiveFailures = 0
    while (!signal.aborted && youtubeIsLive(metadata)) {
      const inputs = youtubeInputs(metadata)
      if (inputs.length < 1 || inputs.length > 2)
        throw new MediaSourceProcessError(
          'YOUTUBE_INPUT_COUNT',
          'YouTube returned an unsupported input layout',
        )
      const args = [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'warning',
        '-progress',
        'pipe:1',
        '-stats_period',
        '1',
      ]
      for (const input of inputs) args.push(...buildMediaInputArgs(input, true, 0))
      args.push(
        '-map',
        '0:v:0',
        '-map',
        inputs.length === 1 ? '0:a:0?' : '1:a:0',
        '-c',
        'copy',
        '-flvflags',
        'no_duration_filesize',
        '-f',
        'flv',
        `${options.ingestBaseUrl.replace(/\/+$/, '')}/${work.ingestPath}`,
      )
      let relayError: unknown = null
      try {
        await runProcess(
          youtubeLiveFfmpegCommand(options),
          args,
          signal,
          2 * 1024 * 1024,
          LIVE_RELAY_PROGRESS_TIMEOUT_MS,
        )
      } catch (error) {
        if (signal.aborted) break
        relayError = error
      }
      if (signal.aborted) break

      // A zero exit code is not proof that a live source ended. Signed GVS
      // URLs can terminate cleanly at EOF while the YouTube broadcast remains
      // live. Resolve again with the current browser cookies before deciding
      // whether this relay generation completed or must restart.
      const refreshed = await resolveYoutube('live')
      metadata = refreshed.metadata
      if (!youtubeIsLive(metadata)) break

      const currentRecordingCount = await countMediaSourceRecordings(
        options.recordingRoot,
        work.ingestPath,
      )
      consecutiveFailures = nextLiveRelayFailureCount(
        consecutiveFailures,
        recordingCount,
        currentRecordingCount,
      )
      recordingCount = currentRecordingCount
      const code =
        relayError instanceof MediaSourceProcessError
          ? relayError.code
          : relayError
            ? 'MEDIA_COMMAND_FAILED'
            : 'YOUTUBE_LIVE_EARLY_EOF'
      await observer.retrying?.(code)
      await writeSourceRestartMarker(options.recordingRoot, work.ingestPath)
      if (consecutiveFailures >= maxConsecutiveFailures) {
        throw new MediaSourceProcessError(
          'YOUTUBE_LIVE_RELAY_STALLED',
          `YouTube live relay made no recording progress after ${consecutiveFailures} consecutive failures`,
        )
      }
      await new Promise(resolvePromise => setTimeout(resolvePromise, 1_000))
    }
    if (signal.aborted) throw abortError()
    const directory = safeChild(options.recordingRoot, work.ingestPath)
    const count = await stableRecordingCount(directory, signal)
    return { expectedSegments: count, sourceDurationUs: null, sourceKind: 'youtube_live' }
  }
}
