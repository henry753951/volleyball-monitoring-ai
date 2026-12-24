import { rm } from 'node:fs/promises'
import { hostname } from 'node:os'
import { dirname, resolve } from 'node:path'
import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  claimDrainingMediaSourceWork,
  claimMediaSourceWork,
  claimStoppedMediaSourceWork,
  failMediaSourceWork,
  finalizeMediaSourceIfDrained,
  heartbeatMediaSourceWork,
  listCompletedMediaSpoolCandidates,
  mediaSourceWorkStates,
  recordMediaSourceClassification,
  recordMediaSourceRelayError,
  recordMediaSourceRelayHealthy,
  recordMediaSourceResolution,
  recordMediaSourceResume,
  releaseMediaSourceLease,
  requestMediaSourceCompletion,
  retryMediaSourceWork,
  type ClaimedMediaSourceWork,
  type SourceCompletion,
} from './source-work.js'
import {
  countMediaSourceRecordings,
  type MediaSourceProcessObserver,
  type YoutubeResolutionSnapshot,
} from './source-process.js'

export type MediaSourceRunner = (
  work: ClaimedMediaSourceWork,
  observer: MediaSourceProcessObserver,
  signal: AbortSignal,
) => Promise<SourceCompletion>

type ActiveSource = {
  controller: AbortController
  phase: 'source' | 'draining'
  promise: Promise<void>
  relayErrorAt: string | null
  relayErrorName: string | null
  retryBudgetReset: boolean
  stopRequested: boolean
  work: ClaimedMediaSourceWork
}

export type MediaSourceRuntimeOptions = {
  concurrency?: number
  drainConcurrency?: number
  database: PrismaClient
  leaseSeconds?: number
  maxAttempts?: number
  owner?: string
  /** How long a stopped RTMP source may wait for its last recording file. */
  lastRecordingWaitMs?: number
  pollIntervalMs?: number
  recordingRoot: string
  run: MediaSourceRunner
  log?: (message: string) => void
}

function errorCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') return error.code
  return error instanceof Error ? error.name.toUpperCase() : 'MEDIA_SOURCE_FAILED'
}

export function completedMediaSpoolPath(recordingRoot: string, ingestPath: string): string {
  const root = resolve(recordingRoot)
  const target = resolve(root, ingestPath)
  if (!ingestPath || ingestPath === '.' || dirname(target) !== root) {
    throw new Error('completed media spool path is outside the recording root')
  }
  return target
}

export async function cleanupCompletedMediaSpools(
  database: PrismaClient,
  recordingRoot: string,
  options: {
    load?: typeof listCompletedMediaSpoolCandidates
    remove?: (path: string) => Promise<void>
  } = {},
): Promise<number> {
  const candidates = await (options.load ?? listCompletedMediaSpoolCandidates)(database)
  const remove = options.remove ?? (path => rm(path, { force: true, recursive: true }))
  for (const candidate of candidates) {
    await remove(completedMediaSpoolPath(recordingRoot, candidate.ingestPath))
  }
  return candidates.length
}

export function mediaSourceRetryDelay(
  code: string,
  attempts: number,
  maxAttempts: number,
): number | null {
  if (code === 'YOUTUBE_UPCOMING') return 30_000
  if (attempts >= maxAttempts) return null
  return Math.min(30_000, 1_000 * 2 ** Math.max(0, attempts - 1))
}

export function mediaSourceCheckpointProgressed(
  previousSegmentIndex: number,
  previousCaptureTimeUs: bigint,
  segmentIndex: number,
  captureTimeUs: bigint,
): boolean {
  return segmentIndex > previousSegmentIndex && captureTimeUs > previousCaptureTimeUs
}

export class MediaSourceRuntime {
  readonly #active = new Map<string, ActiveSource>()
  readonly #owner: string
  #timer: ReturnType<typeof setInterval> | undefined
  #tickPromise: Promise<void> | undefined
  #stopping = false
  #lastHeartbeatAt: string | null = null
  #lastSuccessAt: string | null = null
  #lastErrorAt: string | null = null
  #lastErrorName: string | null = null
  #failedCount = 0

  constructor(private readonly options: MediaSourceRuntimeOptions) {
    this.#owner = options.owner ?? `${hostname()}:${process.pid}`
  }

  get snapshot() {
    const relayErrors = [...this.#active.values()]
      .filter(active => active.relayErrorAt && active.relayErrorName)
      .sort((left, right) => (right.relayErrorAt ?? '').localeCompare(left.relayErrorAt ?? ''))
    const latestRelayError = relayErrors[0]
    return {
      active: this.#active.size,
      activeFailureCount: relayErrors.length,
      activeLastErrorAt: latestRelayError?.relayErrorAt ?? null,
      activeLastErrorName: latestRelayError?.relayErrorName ?? null,
      failedCount: this.#failedCount,
      lastErrorAt: this.#lastErrorAt,
      lastErrorName: this.#lastErrorName,
      lastHeartbeatAt: this.#lastHeartbeatAt,
      lastSuccessAt: this.#lastSuccessAt,
      owner: this.#owner,
      runningCaptureIds: [...this.#active.values()].map(value => value.work.captureSessionId),
    }
  }

  async start(): Promise<void> {
    this.#stopping = false
    await this.#cleanupCompletedSpools()
    await this.tick()
    this.#timer = setInterval(
      () =>
        void this.tick().catch(error => {
          this.options.log?.(`media-source scheduler tick failed: ${errorCode(error)}`)
        }),
      this.options.pollIntervalMs ?? 250,
    )
  }

  async tick(): Promise<void> {
    if (this.#stopping) return
    if (this.#tickPromise) return this.#tickPromise
    this.#lastHeartbeatAt = new Date().toISOString()
    this.#tickPromise = this.#tick()
      .then(() => {
        this.#lastSuccessAt = new Date().toISOString()
      })
      .catch(error => {
        this.#failedCount += 1
        this.#lastErrorAt = new Date().toISOString()
        this.#lastErrorName = errorCode(error)
        throw error
      })
      .finally(() => {
        this.#tickPromise = undefined
      })
    return this.#tickPromise
  }

  async #tick(): Promise<void> {
    const activeIds = [...this.#active.keys()]
    if (activeIds.length > 0) {
      const states = await mediaSourceWorkStates(this.options.database, activeIds)
      for (const [id, active] of this.#active) {
        const state = states.get(id)
        if (state?.sourceOnline && (!active.retryBudgetReset || active.relayErrorName)) {
          active.relayErrorAt = null
          active.relayErrorName = null
          active.retryBudgetReset = true
          active.work.attempts = 0
          await recordMediaSourceRelayHealthy(this.options.database, id, this.#owner)
        }
        if (
          !['RUNNING', 'DRAINING'].includes(state?.status ?? '') &&
          !active.controller.signal.aborted
        ) {
          active.stopRequested = state?.status === 'STOP_REQUESTED' || state === undefined
          active.controller.abort()
        }
      }
      await heartbeatMediaSourceWork(
        this.options.database,
        this.#owner,
        activeIds,
        this.options.leaseSeconds ?? 30,
      )
    }

    const draining = [...this.#active.values()].filter(active => active.phase === 'draining').length
    const drainAvailable = (this.options.drainConcurrency ?? 16) - draining
    if (drainAvailable > 0) {
      const claimedDraining = await claimDrainingMediaSourceWork(
        this.options.database,
        this.#owner,
        drainAvailable,
        this.options.leaseSeconds ?? 30,
      )
      for (const work of claimedDraining) this.#launchDraining(work)
    }

    // Stopping must not wait for a source slot: other sources may hold them for hours.
    if (drainAvailable > 0) {
      const stopped = await claimStoppedMediaSourceWork(
        this.options.database,
        this.#owner,
        drainAvailable,
        this.options.leaseSeconds ?? 30,
      )
      for (const work of stopped) if (!this.#active.has(work.id)) this.#launchStopped(work)
    }

    const running = [...this.#active.values()].filter(active => active.phase === 'source').length
    const available = (this.options.concurrency ?? 2) - running
    if (available <= 0) return
    const claimed = await claimMediaSourceWork(
      this.options.database,
      this.#owner,
      available,
      this.options.leaseSeconds ?? 30,
    )
    for (const work of claimed) this.#launch(work)
  }

  #launch(work: ClaimedMediaSourceWork): void {
    const controller = new AbortController()
    const active: ActiveSource = {
      controller,
      phase: 'source',
      promise: Promise.resolve(),
      relayErrorAt: null,
      relayErrorName: null,
      retryBudgetReset: false,
      stopRequested: false,
      work,
    }
    active.promise = this.#run(active).finally(() => this.#active.delete(work.id))
    this.#active.set(work.id, active)
  }

  #launchStopped(work: ClaimedMediaSourceWork): void {
    const controller = new AbortController()
    const active: ActiveSource = {
      controller,
      phase: 'draining',
      promise: Promise.resolve(),
      relayErrorAt: null,
      relayErrorName: null,
      retryBudgetReset: false,
      stopRequested: true,
      work,
    }
    active.promise = this.#completeStopped(work)
      .catch(error => this.options.log?.(`media-source stop failed: ${errorCode(error)}`))
      .finally(() => this.#active.delete(work.id))
    this.#active.set(work.id, active)
  }

  #launchDraining(work: ClaimedMediaSourceWork): void {
    const active: ActiveSource = {
      controller: new AbortController(),
      phase: 'draining',
      promise: Promise.resolve(),
      relayErrorAt: null,
      relayErrorName: null,
      retryBudgetReset: false,
      stopRequested: false,
      work,
    }
    active.promise = this.#drain(work)
      .catch(error => this.options.log?.(`media-source stop failed: ${errorCode(error)}`))
      .finally(() => this.#active.delete(work.id))
    this.#active.set(work.id, active)
  }

  /**
   * The encoder may still be sending, so the last minute sits in an open recording file.
   * Returns false when this worker shuts down first; the next one then takes the stop over.
   */
  async #lastRtmpRecordingClosed(work: ClaimedMediaSourceWork): Promise<boolean> {
    if (work.sourceKind !== 'rtmp') return true
    const count = () => countMediaSourceRecordings(this.options.recordingRoot, work.ingestPath)
    const before = await count()
    const deadline = Date.now() + (this.options.lastRecordingWaitMs ?? 80_000)
    while (!this.#stopping && Date.now() < deadline && (await count()) === before) {
      const capture = await this.options.database.captureSession.findUnique({
        select: { sourceOnline: true },
        where: { id: work.captureSessionId },
      })
      if (!capture?.sourceOnline) {
        // The stream server closes the file a moment after the encoder has gone.
        await new Promise(resolvePromise => setTimeout(resolvePromise, 5_000))
        break
      }
      await new Promise(resolvePromise => setTimeout(resolvePromise, 1_000))
    }
    return !this.#stopping
  }

  async #completeStopped(work: ClaimedMediaSourceWork): Promise<void> {
    if (!(await this.#lastRtmpRecordingClosed(work))) return
    const expectedSegments = await countMediaSourceRecordings(
      this.options.recordingRoot,
      work.ingestPath,
    )
    const sourceKind = ['youtube', 'youtube_live', 'youtube_vod', 'local_mp4'].includes(
      work.captureSourceKind ?? '',
    )
      ? (work.captureSourceKind as SourceCompletion['sourceKind'])
      : work.sourceKind
    await this.#complete(work, {
      expectedSegments,
      sourceDurationUs: work.captureSourceDurationUs ?? null,
      sourceKind,
    })
  }

  async #run(active: ActiveSource): Promise<void> {
    const { work } = active
    const state: {
      classification: Pick<SourceCompletion, 'sourceDurationUs' | 'sourceKind'> | null
      resolutionHistory: YoutubeResolutionSnapshot[]
    } = { classification: null, resolutionHistory: [] }
    const observer: MediaSourceProcessObserver = {
      classified: async value => {
        state.classification = value
        await recordMediaSourceClassification(this.options.database, work.captureSessionId, value)
        this.options.log?.(
          `media-source classified capture=${work.captureSessionId} kind=${value.sourceKind}`,
        )
      },
      retrying: async code => {
        active.relayErrorAt = new Date().toISOString()
        active.relayErrorName = code
        active.retryBudgetReset = false
        await recordMediaSourceRelayError(this.options.database, work.id, this.#owner, code)
        this.options.log?.(
          `media-source live relay retry capture=${work.captureSessionId} code=${code}`,
        )
      },
      resumed: async (segmentIndex, captureTimeUs) => {
        const progressed = mediaSourceCheckpointProgressed(
          work.resumeSegmentIndex,
          work.resumeCaptureTimeUs,
          segmentIndex,
          captureTimeUs,
        )
        await recordMediaSourceResume(this.options.database, work.id, segmentIndex, captureTimeUs)
        work.resumeSegmentIndex = segmentIndex
        work.resumeCaptureTimeUs = captureTimeUs
        if (progressed && !active.retryBudgetReset) {
          active.relayErrorAt = null
          active.relayErrorName = null
          active.retryBudgetReset = true
          work.attempts = 0
          await recordMediaSourceRelayHealthy(this.options.database, work.id, this.#owner)
          this.options.log?.(
            `media-source checkpoint advanced capture=${work.captureSessionId} retry_budget_reset=true`,
          )
        }
      },
      resolved: async metadata => {
        state.resolutionHistory = [...state.resolutionHistory, metadata].slice(-12)
        await recordMediaSourceResolution(this.options.database, work.id, this.#owner, {
          ...metadata,
          resolutionHistory: state.resolutionHistory,
        })
        this.options.log?.(
          `media-source resolved capture=${work.captureSessionId} cookie_revision=${metadata.cookieRevision ?? 'none'} player_client=${metadata.playerClient ?? 'unknown'} formats=${metadata.selectedFormatIds.join(',') || 'unknown'}`,
        )
      },
    }
    try {
      const completion = await this.options.run(work, observer, active.controller.signal)
      // A runner may return a normal completion after its child process has
      // already observed SIGTERM (for example, while a pod is being replaced).
      // Never turn that worker shutdown into a clean capture completion. The
      // next worker must reclaim the durable work and resume the live relay.
      if (active.controller.signal.aborted) {
        await this.#handleAbort(active, state)
        return
      }
      active.phase = 'draining'
      await this.#complete(work, completion)
    } catch (error) {
      if (active.controller.signal.aborted) {
        await this.#handleAbort(active, state)
        return
      }
      const code = errorCode(error)
      const delayMs = mediaSourceRetryDelay(code, work.attempts, this.options.maxAttempts ?? 5)
      if (delayMs !== null) {
        this.options.log?.(
          `media-source retry capture=${work.captureSessionId} code=${code} delay_ms=${delayMs}`,
        )
        await retryMediaSourceWork(this.options.database, work.id, code, delayMs)
      } else {
        this.options.log?.(`media-source failed capture=${work.captureSessionId} code=${code}`)
        await failMediaSourceWork(this.options.database, work.id, code)
      }
    }
  }

  async #handleAbort(
    active: ActiveSource,
    state: { classification: Pick<SourceCompletion, 'sourceDurationUs' | 'sourceKind'> | null },
  ): Promise<void> {
    if (!active.stopRequested) {
      await retryMediaSourceWork(this.options.database, active.work.id, 'WORKER_STOPPED', 0)
      this.options.log?.(
        `media-source worker shutdown capture=${active.work.captureSessionId} retry=true`,
      )
      return
    }
    if (!(await this.#lastRtmpRecordingClosed(active.work))) return
    const expectedSegments = await countMediaSourceRecordings(
      this.options.recordingRoot,
      active.work.ingestPath,
    )
    await this.#complete(active.work, {
      expectedSegments,
      sourceDurationUs: state.classification?.sourceDurationUs ?? null,
      sourceKind: state.classification?.sourceKind ?? active.work.sourceKind,
    })
  }

  async #complete(work: ClaimedMediaSourceWork, completion: SourceCompletion): Promise<void> {
    await requestMediaSourceCompletion(this.options.database, work.id, completion)
    this.options.log?.(
      `media-source draining capture=${work.captureSessionId} expected_segments=${completion.expectedSegments}`,
    )
    await this.#drain(work)
  }

  async #drain(work: ClaimedMediaSourceWork): Promise<void> {
    while (!this.#stopping) {
      if (await finalizeMediaSourceIfDrained(this.options.database, work.id)) {
        await this.#cleanupCompletedSpools()
        return
      }
      await new Promise(resolvePromise => setTimeout(resolvePromise, 250))
    }
    await releaseMediaSourceLease(this.options.database, work.id)
  }

  async #cleanupCompletedSpools(): Promise<void> {
    try {
      const removed = await cleanupCompletedMediaSpools(
        this.options.database,
        this.options.recordingRoot,
      )
      if (removed > 0) this.options.log?.(`media-source cleaned completed spools=${removed}`)
    } catch (error) {
      this.options.log?.(`media-source completed spool cleanup failed: ${errorCode(error)}`)
    }
  }

  async stop(): Promise<void> {
    this.#stopping = true
    if (this.#timer) clearInterval(this.#timer)
    if (this.#tickPromise) await this.#tickPromise
    for (const active of this.#active.values()) active.controller.abort()
    await Promise.allSettled([...this.#active.values()].map(active => active.promise))
    this.#timer = undefined
  }
}
