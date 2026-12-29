import { parseAnalysisFrameChunk, type AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { computed, readonly, ref, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { netHealth } from '~/lib/app/netHealth'
import { joinPieces, requestBytes } from '~/lib/app/netRequest'
import type { OverlayFrameTiming } from '~/utils/media/overlayFrameTimeline'

interface AnalysisDataManifestChunk {
  chunk_index: number
  start_frame_index: string
  frame_count: number
  url: string
  byte_length: string
  sha256: string
}

export interface AnalysisDataManifest {
  schema_version: '1.0.0'
  analysis_id: string
  analysis_data_version: string
  video: { width: number; height: number; fps: { num: number; den: number }; total_frames: string }
  frame_timing: OverlayFrameTiming | null
  chunk_frame_count: number
  chunks: AnalysisDataManifestChunk[]
  action_taxonomy: { id?: string; version?: string; labels?: string[] } | null
}

function parseManifest(value: unknown): AnalysisDataManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('AnalysisData manifest is not an object')
  const input = value as Record<string, unknown>
  const video = input.video as Record<string, unknown> | undefined
  const fps = video?.fps as Record<string, unknown> | undefined
  const chunks = input.chunks
  if (
    input.schema_version !== '1.0.0' ||
    typeof input.analysis_id !== 'string' ||
    typeof input.analysis_data_version !== 'string' ||
    !video ||
    !Number.isInteger(video.width) ||
    !Number.isInteger(video.height) ||
    !fps ||
    !Number.isInteger(fps.num) ||
    !Number.isInteger(fps.den) ||
    typeof video.total_frames !== 'string' ||
    !/^\d+$/.test(video.total_frames) ||
    !Number.isSafeInteger(input.chunk_frame_count) ||
    Number(input.chunk_frame_count) < 1 ||
    !Array.isArray(chunks)
  )
    throw new TypeError('AnalysisData manifest failed schema validation')
  for (const item of chunks) {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new TypeError('AnalysisData manifest chunk is invalid')
    const chunk = item as Record<string, unknown>
    if (
      !Number.isSafeInteger(chunk.chunk_index) ||
      Number(chunk.chunk_index) < 0 ||
      typeof chunk.start_frame_index !== 'string' ||
      !/^\d+$/.test(chunk.start_frame_index) ||
      !Number.isSafeInteger(chunk.frame_count) ||
      Number(chunk.frame_count) < 1 ||
      typeof chunk.url !== 'string' ||
      typeof chunk.byte_length !== 'string' ||
      !/^\d+$/.test(chunk.byte_length) ||
      typeof chunk.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(chunk.sha256)
    )
      throw new TypeError('AnalysisData manifest chunk failed schema validation')
  }
  if (input.frame_timing != null) {
    const timing = input.frame_timing as Record<string, unknown>
    const totalFrames = Number(BigInt(String(video.total_frames)))
    const validTimes = (value: unknown) =>
      Array.isArray(value) &&
      value.length === totalFrames &&
      value.every(item => typeof item === 'string' && /^\d+$/.test(item))
    if (
      !timing ||
      typeof timing !== 'object' ||
      !validTimes(timing.capture_time_us) ||
      !validTimes(timing.clip_time_us) ||
      typeof timing.capture_end_time_us !== 'string' ||
      !/^\d+$/.test(timing.capture_end_time_us) ||
      typeof timing.clip_end_time_us !== 'string' ||
      !/^\d+$/.test(timing.clip_end_time_us)
    )
      throw new TypeError('AnalysisData frame timing failed schema validation')
  }
  return value as AnalysisDataManifest
}

async function sha256(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
}

const RETRY_MS = 1_000
const RETRY_MAX_MS = 15_000
export function overlayRetryDelay(attempts: number) {
  return Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** Math.max(0, attempts - 1))
}

/** Chunks behind the picture stay, so a small step back needs no request. */
const KEPT_BEHIND = 2
/** A highlight with a long way of the ball goes through so many pieces. */
const MOST_AHEAD = 4
const LATER = '疊圖稍後補上'
const MISSING = '這個回合沒有疊圖資料'

/** The server has answered, and asking again would give the same answer. */
class MissingOverlay extends Error {}

export function createAnalysisFrameChunksService(
  analysisRunId: MaybeRefOrGetter<string | null>,
  frame: MaybeRefOrGetter<number>,
  enabled: MaybeRefOrGetter<boolean> = true,
  /** The last frame of what is played in one go: it is there before that begins. */
  until: () => number | null = () => null,
) {
  const manifest = shallowRef<AnalysisDataManifest | null>(null)
  const chunks = shallowRef(new Map<number, AnalysisFrameChunk>())
  const pending = ref(false)
  const error = shallowRef<Error | null>(null)
  /** The overlay is missing for now and is being asked for again. */
  const retrying = ref(false)
  const controllers = new Map<number, AbortController>()
  let manifestController: AbortController | null = null
  let generation = 0
  let manifestFailures = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  const failed = new Map<number, { attempts: number; retryAt: number }>()

  function abortAll() {
    clearTimeout(retryTimer)
    manifestController?.abort()
    manifestController = null
    for (const controller of controllers.values()) controller.abort()
    controllers.clear()
  }

  function failLater(cause: unknown) {
    const missing = cause instanceof MissingOverlay
    retrying.value = !missing
    error.value = new Error(missing ? MISSING : LATER, { cause })
  }

  async function read(url: string | URL, signal: AbortSignal) {
    const { pieces } = await requestBytes(
      url,
      { credentials: 'include', signal },
      {
        onResponse(response) {
          if (response.ok) return
          if ([403, 404, 410].includes(response.status)) throw new MissingOverlay()
          throw new Error(`AnalysisData returned ${response.status}`)
        },
      },
    )
    return joinPieces(pieces)
  }

  async function loadManifest(id: string, currentGeneration: number) {
    clearTimeout(retryTimer)
    const controller = new AbortController()
    manifestController = controller
    pending.value = !manifestFailures
    try {
      const bytes = await read(
        `/api/v1/analysis-runs/${encodeURIComponent(id)}/analysis-data-manifest`,
        controller.signal,
      )
      const next = parseManifest(JSON.parse(new TextDecoder().decode(bytes)))
      if (currentGeneration !== generation) return
      manifestFailures = 0
      error.value = null
      retrying.value = false
      manifest.value = next
    } catch (cause) {
      if (controller.signal.aborted || currentGeneration !== generation) return
      manifestFailures += 1
      failLater(cause)
      if (retrying.value)
        retryTimer = setTimeout(
          () => void loadManifest(id, currentGeneration),
          overlayRetryDelay(manifestFailures),
        )
    } finally {
      if (manifestController === controller) manifestController = null
      if (currentGeneration === generation) pending.value = false
    }
  }

  const stopRunWatch = watch(
    [() => toValue(analysisRunId), () => toValue(enabled)],
    ([id, isEnabled]) => {
      generation += 1
      abortAll()
      manifest.value = null
      chunks.value = new Map()
      failed.clear()
      manifestFailures = 0
      error.value = null
      retrying.value = false
      pending.value = false
      if (id && isEnabled) void loadManifest(id, generation)
    },
    { immediate: true },
  )

  async function loadChunk(meta: AnalysisDataManifestChunk, currentGeneration: number) {
    if (chunks.value.has(meta.chunk_index) || controllers.has(meta.chunk_index)) return
    if (Date.now() < (failed.get(meta.chunk_index)?.retryAt ?? 0)) return
    const controller = new AbortController()
    controllers.set(meta.chunk_index, controller)
    try {
      const url = new URL(meta.url, window.location.origin)
      if (url.origin !== window.location.origin)
        throw new Error('AnalysisData chunk URL must be same-origin')
      const bytes = await read(url, controller.signal)
      if (
        BigInt(bytes.byteLength) !== BigInt(meta.byte_length) ||
        (await sha256(bytes)) !== meta.sha256.toLowerCase()
      )
        throw new Error('AnalysisData chunk checksum or byte length mismatch')
      const parsed = parseAnalysisFrameChunk(bytes)
      if (
        parsed.chunkIndex !== meta.chunk_index ||
        parsed.startFrameIndex.toString() !== meta.start_frame_index ||
        parsed.frameCount !== meta.frame_count ||
        parsed.analysisId !== manifest.value?.analysis_id ||
        parsed.analysisDataVersion !== manifest.value?.analysis_data_version
      )
        throw new Error('AnalysisData chunk metadata mismatch')
      if (currentGeneration !== generation || controller.signal.aborted) return
      failed.delete(meta.chunk_index)
      if (!failed.size) {
        error.value = null
        retrying.value = false
      }
      chunks.value = new Map(chunks.value).set(meta.chunk_index, parsed)
    } catch (cause) {
      if (controller.signal.aborted || currentGeneration !== generation) return
      const attempts = (failed.get(meta.chunk_index)?.attempts ?? 0) + 1
      failed.set(meta.chunk_index, {
        attempts,
        // A chunk named by the manifest should exist, so a refusal is asked again, but slowly.
        retryAt:
          Date.now() +
          (cause instanceof MissingOverlay ? RETRY_MAX_MS : overlayRetryDelay(attempts)),
      })
      failLater(cause)
      retrying.value = true
    } finally {
      if (controllers.get(meta.chunk_index) === controller) controllers.delete(meta.chunk_index)
      if (currentGeneration === generation && failed.has(meta.chunk_index)) planRetry()
    }
  }

  const targetChunk = computed(() => {
    const currentFrame = toValue(frame)
    return manifest.value && Number.isSafeInteger(currentFrame) && currentFrame >= 0
      ? Math.floor(currentFrame / manifest.value.chunk_frame_count)
      : null
  })

  /** The next piece, or as far as is played in one go. */
  const lastWanted = (target: number) => {
    const size = manifest.value?.chunk_frame_count
    const end = until()
    if (!size || end === null) return target + 1
    return Math.max(target + 1, Math.min(target + MOST_AHEAD, Math.floor(end / size)))
  }
  function loadAround(target: number) {
    const currentManifest = manifest.value
    if (!currentManifest || !toValue(enabled)) return
    for (let index = target; index <= lastWanted(target); index++) {
      const meta = currentManifest.chunks.find(chunk => chunk.chunk_index === index)
      if (meta) void loadChunk(meta, generation)
    }
  }

  /** Also works while the picture is paused, when no new frame asks for the chunk. */
  function planRetry() {
    clearTimeout(retryTimer)
    const target = targetChunk.value
    if (target === null || !failed.size) return
    const next = Math.min(...[...failed.values()].map(item => item.retryAt))
    retryTimer = setTimeout(() => loadAround(target), Math.max(0, next - Date.now()))
  }

  // Follows the chunk, not the frame: this runs every two seconds instead of on every picture.
  const stopChunkWatch = watch(
    [targetChunk, () => until()] as const,
    ([target]) => {
      if (target === null) return
      const last = lastWanted(target)
      const wanted = (index: number) => index >= target && index <= last
      for (const [index, controller] of controllers)
        if (!wanted(index)) {
          controller.abort()
          controllers.delete(index)
        }
      for (const index of failed.keys()) if (!wanted(index)) failed.delete(index)
      const kept = [...chunks.value].filter(
        ([index]) => index >= target - KEPT_BEHIND && index <= last,
      )
      if (kept.length !== chunks.value.size) chunks.value = new Map(kept)
      loadAround(target)
      planRetry()
    },
    { immediate: true },
  )

  const stopRecovery = netHealth.onRecover(() => {
    const id = toValue(analysisRunId)
    if (!id || !toValue(enabled)) return
    if (!manifest.value && retrying.value && !manifestController) void loadManifest(id, generation)
    for (const item of failed.values()) item.retryAt = 0
    if (failed.size && targetChunk.value !== null) loadAround(targetChunk.value)
  })

  const currentChunk = computed(() => {
    const currentFrame = toValue(frame)
    for (const chunk of chunks.value.values()) {
      const start = Number(chunk.startFrameIndex)
      if (currentFrame >= start && currentFrame < start + chunk.frameCount) return chunk
    }
    return null
  })

  function dispose() {
    generation += 1
    stopRunWatch()
    stopChunkWatch()
    stopRecovery()
    abortAll()
  }
  return {
    actionLabels: computed(() => manifest.value?.action_taxonomy?.labels ?? []),
    currentChunk,
    // Reuse the bounded playback cache when a single camera move crosses
    // a chunk boundary. No additional media or analysis is fetched.
    nearby: computed(() => Array.from(chunks.value.values())),
    error: readonly(error),
    manifest: readonly(manifest),
    pending: readonly(pending),
    retrying: readonly(retrying),
    dispose,
  }
}
