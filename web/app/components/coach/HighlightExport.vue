<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Clapperboard, Download } from 'lucide-vue-next'
import {
  coachHighlightFingerprint,
  coachHighlightFingerprintSource,
} from '~/utils/coach/coachHighlightFingerprint'
import type { CoachPlayerActionEvent } from '~/utils/coach/coachPlayerActions'

const props = defineProps<{
  matchId: string
  events: CoachPlayerActionEvent[]
  /** Omitted for a manual selection. An empty set never falls back to all contacts. */
  winningIds?: ReadonlySet<string>
  replays: ReadonlyMap<
    string,
    {
      readonly clip: {
        readonly id: string
        readonly duration_us: string
      } | null
    } | null
  >
  subjectLabel: string
  filterLabel: string
  loading?: boolean
}>()

type ExportJob = {
  id: string
  status: 'queued' | 'running' | 'completed' | 'failed'
  progress: number
  total_events: number
  error: { code: string; message: string } | null
  download_url: string | null
  download_filename: string
  source_fingerprint: string | null
  created_at: string
}

const job = shallowRef<ExportJob | null>(null)
const error = ref('')
const starting = ref(false)
const fingerprint = ref('')
let controller: AbortController | null = null
let generation = 0

const highlights = computed(() => props.winningIds !== undefined)
const selected = computed(() => {
  const ids = props.winningIds
  return ids ? props.events.filter(event => ids.has(event.id)) : props.events
})
const entries = computed(() =>
  selected.value.flatMap(event => {
    const clip = props.replays.get(event.rallyId)?.clip
    return clip
      ? [
          {
            event_id: event.id,
            rally_id: event.rallyId,
            clip_job_id: clip.id,
            clip_duration_us: clip.duration_us,
            anchor_time_us: event.anchorTimeUs,
            set_number: event.setNumber,
            rally_ordinal: event.rallyOrdinal,
            action_key: event.actionKey,
            action_label: event.actionLabel,
          },
        ]
      : []
  }),
)
const requestSignature = computed(() =>
  coachHighlightFingerprintSource({
    subjectLabel: props.subjectLabel,
    filterLabel: props.filterLabel,
    events: entries.value,
  }),
)
const running = computed(() => job.value?.status === 'queued' || job.value?.status === 'running')
/** Known reasons in plain words; anything else is not text for a coach. */
function exportErrorText(code?: string) {
  if (code === 'CLIP_SOURCE_MISSING' || code === 'HIGHLIGHT_SOURCE_MISSING')
    return '有些影片已經不在了，做不出來。'
  if (code === 'CLIP_UNAVAILABLE') return '有些影片剛更新，請再試一次。'
  return '影片沒有做成，請再試一次。'
}
/** A dropped line while waiting is not a failed video. */
class ExportRefused extends Error {}
const line = computed(() => {
  if (error.value) return error.value
  if (job.value?.status === 'completed') return `已完成 ${job.value.total_events} 段`
  if (running.value)
    return job.value?.status === 'queued' ? '排隊中' : `已完成 ${job.value?.progress ?? 0}%`
  if (!selected.value.length) return ''
  if (!entries.value.length) return props.loading ? '' : '這些球還沒有影片'
  return entries.value.length < selected.value.length
    ? `有影片 ${entries.value.length}／${selected.value.length} 段`
    : `${props.filterLabel} · ${entries.value.length} 段`
})

/** Going through the players quickly should not ask the server once for each of them. */
const RESTORE_AFTER_MS = 500
let restoreTimer: ReturnType<typeof setTimeout> | undefined
function restoreSoon() {
  forget()
  clearTimeout(restoreTimer)
  restoreTimer = setTimeout(() => void restoreExisting(), RESTORE_AFTER_MS)
}
function forget() {
  generation += 1
  controller?.abort()
  controller = null
  starting.value = false
  job.value = null
  error.value = ''
  fingerprint.value = ''
}
onBeforeUnmount(() => {
  clearTimeout(restoreTimer)
  forget()
})
onMounted(restoreSoon)
watch([requestSignature, highlights, () => props.matchId, () => props.loading], restoreSoon)

async function readResponse(response: Response) {
  const body = (await response.json().catch(() => null)) as
    | ExportJob
    | { code?: string; message?: string }
    | null
  if (!response.ok)
    throw new ExportRefused(exportErrorText(body && 'code' in body ? body.code : undefined))
  return body as ExportJob
}

async function poll(jobId: string, signal: AbortSignal) {
  let wait = 1_000
  while (!signal.aborted) {
    await new Promise<void>(resolve => window.setTimeout(resolve, wait))
    if (signal.aborted) return
    try {
      const response = await fetch(
        `/api/v1/matches/${encodeURIComponent(props.matchId)}/highlight-exports/${encodeURIComponent(jobId)}`,
        { signal },
      )
      // The server is busy or restarting; the job itself goes on.
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`)
      const next = await readResponse(response)
      if (signal.aborted) return
      job.value = next
      wait = 1_000
    } catch (cause) {
      if (signal.aborted || cause instanceof ExportRefused) throw cause
      wait = Math.min(wait * 2, 10_000)
    }
    if (job.value?.status === 'completed' || job.value?.status === 'failed') return
  }
}

/** Looks for a video that was made before. Without an answer the button simply makes a new one. */
async function restoreExisting() {
  if (props.loading || !entries.value.length) return
  const currentGeneration = ++generation
  const currentController = new AbortController()
  controller = currentController
  try {
    const currentFingerprint = await coachHighlightFingerprint({
      subjectLabel: props.subjectLabel,
      filterLabel: props.filterLabel,
      events: entries.value,
    })
    if (currentGeneration !== generation) return
    fingerprint.value = currentFingerprint
    const response = await fetch(
      `/api/v1/matches/${encodeURIComponent(props.matchId)}/highlight-exports?source_fingerprint=${currentFingerprint}`,
      { signal: currentController.signal },
    )
    if (response.status === 204 || !response.ok) return
    const found = await readResponse(response)
    if (currentGeneration !== generation || found.status === 'failed') return
    job.value = found
    if (running.value) await poll(found.id, currentController.signal)
    if (job.value?.status === 'failed') error.value = exportErrorText(job.value.error?.code)
  } catch (cause) {
    if (!currentController.signal.aborted) console.warn('[highlight export]', cause)
  } finally {
    if (currentGeneration === generation) controller = null
  }
}

async function startExport() {
  if (running.value || starting.value || props.loading || !entries.value.length) return
  clearTimeout(restoreTimer)
  const currentGeneration = ++generation
  controller?.abort()
  const currentController = new AbortController()
  controller = currentController
  error.value = ''
  job.value = null
  starting.value = true
  try {
    const currentFingerprint =
      fingerprint.value ||
      (await coachHighlightFingerprint({
        subjectLabel: props.subjectLabel,
        filterLabel: props.filterLabel,
        events: entries.value,
      }))
    if (currentGeneration !== generation) return
    fingerprint.value = currentFingerprint
    const response = await fetch(
      `/api/v1/matches/${encodeURIComponent(props.matchId)}/highlight-exports`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schema_version: '1.0.0',
          source_fingerprint: currentFingerprint,
          subject_label: props.subjectLabel,
          filter_label: props.filterLabel,
          events: entries.value,
        }),
        signal: currentController.signal,
      },
    )
    const started = await readResponse(response)
    if (currentGeneration !== generation) return
    job.value = started
    starting.value = false
    if (started.status !== 'completed') await poll(started.id, currentController.signal)
    if (job.value?.status === 'failed') error.value = exportErrorText(job.value.error?.code)
  } catch (cause) {
    if (currentController.signal.aborted) return
    console.warn('[highlight export]', cause)
    error.value = cause instanceof ExportRefused ? cause.message : '沒有連線，請稍後再試。'
  } finally {
    if (currentGeneration === generation) {
      starting.value = false
      controller = null
    }
  }
}
</script>

<template>
  <div class="highlight-export">
    <UiButton
      v-if="job?.status === 'completed' && job.download_url"
      :href="job.download_url"
      :download="job.download_filename"
      size="lg"
      block
      ><Download :size="18" />{{ highlights ? '下載精彩影片' : '下載選取片段' }}</UiButton
    >
    <UiButton
      v-else
      size="lg"
      block
      :variant="highlights ? 'primary' : 'secondary'"
      :disabled="loading || !entries.length || running"
      :loading="starting"
      @click="startExport"
      ><Clapperboard :size="18" />{{
        running ? '正在製作' : highlights ? '做成精彩影片' : '匯出選取片段'
      }}</UiButton
    >
    <div
      v-if="running"
      class="highlight-export__bar"
      role="progressbar"
      aria-label="影片進度"
      :aria-valuenow="job?.progress ?? 0"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <i :style="{ transform: `scaleX(${(job?.progress ?? 0) / 100})` }" />
    </div>
    <p :class="{ 'is-error': error }" aria-live="polite">{{ line }}</p>
  </div>
</template>

<style scoped>
.highlight-export {
  display: grid;
  gap: var(--s2);
}
.highlight-export p {
  min-height: 1.4em;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}
.highlight-export p.is-error {
  color: var(--bad);
}
.highlight-export__bar {
  height: 4px;
  overflow: hidden;
  border-radius: var(--r1);
  background: var(--surface-2);
}
.highlight-export__bar i {
  width: 100%;
  height: 100%;
  display: block;
  background: var(--fill);
  transform-origin: 0 50%;
  transition: transform var(--t-base) linear;
}
</style>
