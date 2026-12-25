<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coachDomain'
import type { StageLayers, TeamColors } from '~/lib/stageLink'
import { omeLiveManifestUrl } from '~/lib/omeLivePlayback'
import { liveCaptureId, playableRallies, rallyClipUrl } from '~/utils/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  /** Another scene covers the replayed match; a live source keeps running. */
  paused?: boolean
  /** The audience sees the match now. */
  onAir?: boolean
  /** Stays on the last picture of the match instead of starting over. */
  stops?: boolean
  rate?: number
  /** For the AI layers of a match that is played back. */
  overlay?: {
    match: CoachMatchState['match']
    analytics: CoachMatchAnalytics | null
    layers: StageLayers
    colors: TeamColors
    level: number
  } | null
}>()
/** Kept by the parent, so the match goes on where another scene interrupted it. */
const position = defineModel<number>('position', { default: 0 })
const emit = defineEmits<{
  rally: [value: CoachRally | null]
  live: [value: boolean]
  /** Seconds between the server receiving the picture and it being seen here. */
  delay: [value: number | null]
  /** There is something to look at. Without it the big screen shows the teams instead. */
  picture: [value: boolean]
}>()

const RETRY_MS = 5_000
const endpoints = usePublicEndpoints()
const captureId = computed(() => liveCaptureId(props.match))
const manifestUrl = ref<string | null>(null)
const playing = ref(false)
const played = ref(false)
let retry: ReturnType<typeof setTimeout> | undefined

async function open(id: string) {
  const session = await useCoreDomain()
    .captureSession(id)
    .catch(() => null)
  if (id !== captureId.value) return
  if (session?.ingestPath)
    manifestUrl.value = omeLiveManifestUrl(endpoints.liveHlsBaseUrl.value, session.ingestPath)
  else retry = setTimeout(() => void open(id), RETRY_MS)
}
watch(
  captureId,
  id => {
    clearTimeout(retry)
    manifestUrl.value = null
    playing.value = false
    played.value = false
    if (id && import.meta.client) void open(id)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(retry))
function onPlaying(value: boolean) {
  playing.value = value
  if (value) played.value = true
}
watch(playing, value => emit('live', value), { immediate: true })

/**
 * Without a live source the match plays back rally by rally, without the breaks. The next clip is
 * loaded behind the current one, and the last picture stays until it can play.
 */
const reel = computed(() => (captureId.value ? [] : playableRallies(props.match)))
const at = computed(() => position.value % Math.max(1, reel.value.length))
interface Player {
  rally: CoachRally
  url: string
}
function playerAt(index: number): Player | null {
  const rally = reel.value[index % Math.max(1, reel.value.length)]
  const url = rally ? rallyClipUrl(rally) : null
  return rally && url ? { rally, url } : null
}
const wanted = computed(() => playerAt(at.value))
/** The clip on screen. It changes only when the wanted one can play. */
const shown = shallowRef<Player | null>(null)
const players = computed(() => {
  const list: Player[] = []
  for (const player of [shown.value, wanted.value, playerAt(at.value + 1)])
    if (player && !list.some(item => item.url === player.url)) list.push(player)
  return list
})
watch(
  () => (captureId.value ? null : shown.value?.rally.id),
  id => emit('rally', reel.value.find(rally => rally.id === id) ?? null),
  { immediate: true },
)
watch(
  [captureId, played, shown],
  () => emit('picture', captureId.value ? played.value : shown.value !== null),
  { immediate: true },
)

const clips = new Map<string, { restart: () => void; goOn: () => void }>()
const ready = new Set<string>()
/** Asked for again under a new key. */
const attempts = reactive(new Map<string, number>())
let again: ReturnType<typeof setTimeout> | undefined
let failures = 0
function bring() {
  const next = wanted.value
  if (!next || !ready.has(next.url)) return
  failures = 0
  shown.value = next
}
watch(captureId, () => {
  shown.value = null
  ready.clear()
})
watch(
  () => wanted.value?.url,
  url => {
    clearTimeout(again)
    bring()
    if (url && failed.has(url)) void retryLater(url)
  },
)
function onReady(url: string) {
  ready.add(url)
  failed.delete(url)
  if (url === wanted.value?.url) bring()
}
function over(url: string) {
  if (url !== wanted.value?.url) return
  if (reel.value.length < 2) {
    clips.get(url)?.restart()
    return
  }
  if (props.stops && at.value === reel.value.length - 1) return
  ready.delete(url)
  position.value = (at.value + 1) % reel.value.length
}
watch(
  () => props.stops,
  stops => {
    // It stood on the last picture; now it may go on.
    if (!stops && wanted.value && at.value === reel.value.length - 1)
      clips.get(wanted.value.url)?.goOn()
  },
)

/**
 * A bad line must not race through the match: a clip that cannot be read is asked for again, more
 * and more slowly, and only one that the server does not have is left out.
 */
const CLIP_RETRY_MS = 1_000
const CLIP_RETRY_MAX_MS = 30_000
const SKIP_MS = 5_000
const failed = new Set<string>()
function onFailed(url: string) {
  failed.add(url)
  ready.delete(url)
  if (url === wanted.value?.url) void retryLater(url)
}
async function retryLater(url: string) {
  clearTimeout(again)
  const status = await fetch(url, { headers: { Range: 'bytes=0-0' }, credentials: 'include' })
    .then(answer => {
      void answer.body?.cancel()
      return answer.status
    })
    .catch(() => 0)
  if (url !== wanted.value?.url) return
  const missing = status === 404 || status === 410
  const wait = Math.min(CLIP_RETRY_MAX_MS, CLIP_RETRY_MS * 2 ** failures) * (1 + Math.random() / 4)
  failures += 1
  again = setTimeout(
    () => (missing ? over(url) : ask(url)),
    missing ? Math.max(SKIP_MS, wait) : wait,
  )
}
function ask(url: string) {
  failed.delete(url)
  attempts.set(url, (attempts.get(url) ?? 0) + 1)
}
function lineIsBack() {
  const url = wanted.value?.url
  if (!url || !failed.has(url)) return
  clearTimeout(again)
  failures = 0
  ask(url)
}
onMounted(() => window.addEventListener('online', lineIsBack))
onBeforeUnmount(() => {
  clearTimeout(again)
  window.removeEventListener('online', lineIsBack)
})
</script>

<template>
  <div class="live">
    <template v-if="captureId">
      <StageFeed
        v-if="manifestUrl"
        :src="manifestUrl"
        :on-air="onAir"
        @playing="onPlaying"
        @delay="emit('delay', $event?.totalS ?? null)"
      />
      <p v-if="!played">正在連接直播</p>
      <p v-else-if="!playing" class="live__lost" role="status">直播訊號中斷，正在重新連接</p>
    </template>
    <template v-else-if="players.length">
      <StageLiveClip
        v-for="item in players"
        :key="`${item.url} ${attempts.get(item.url) ?? 0}`"
        :ref="node => (node ? clips.set(item.url, node as never) : clips.delete(item.url))"
        :url="item.url"
        :class="{ waiting: item.url !== shown?.url }"
        :playing="item.url === shown?.url && !paused"
        :early="shown !== null"
        :rate="rate"
        @ready="onReady(item.url)"
        @failed="onFailed(item.url)"
        :overlay="
          overlay && item.url === shown?.url ? { ...overlay, rallyId: item.rally.id } : null
        "
        @over="over(item.url)"
      />
      <StageRallyTitle :rally="shown?.rally ?? null" :playing="!paused" />
      <p v-if="!shown">載入比賽畫面</p>
    </template>
    <p v-else>等待比賽畫面</p>
  </div>
</template>

<style scoped>
.live,
.live video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.live video {
  object-fit: cover;
}
.live .waiting {
  visibility: hidden;
}
.live p {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--chalk, #f6f8f4);
  font-size: 54px;
  font-weight: 600;
}
.live .live__lost {
  inset: auto 0 64px;
  justify-self: center;
  width: fit-content;
  margin: 0 auto;
  padding: 14px 32px;
  background: #14171cf2;
  font-size: 34px;
}
</style>
