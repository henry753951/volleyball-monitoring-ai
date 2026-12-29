<script setup lang="ts">
import { dataSaverActive } from '~/composables/app/useDataSaver'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import { STAGE_COVER, STAGE_LEAN } from '~/lib/stage/stageLink'
import type { StageControl, StageLayers, StageTransport, TeamColors } from '~/lib/stage/stageLink'
import { liveCaptureId, playableRallies, rallyClipUrl } from '~/utils/stage/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  /** Another scene covers the replayed match; a live source keeps running. */
  paused?: boolean
  /** The audience sees the match now. */
  onAir?: boolean
  /** Says that the match has ended instead of starting over. */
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
  /** The rally on screen is over; its point may be told. */
  decided: []
  /** The last rally of the match has been told to its end. */
  ended: []
  live: [value: boolean]
  /** Seconds between the server receiving the picture and it being seen here. */
  delay: [value: number | null]
  /** There is something to look at. Without it the big screen shows the teams instead. */
  picture: [value: boolean]
}>()

const captureId = computed(() => liveCaptureId(props.match))
const manifestUrl = useLiveManifest(captureId)
const playing = ref(false)
const played = ref(false)

watch(captureId, () => {
  playing.value = false
  played.value = false
})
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
const lean = inject(STAGE_LEAN, ref(false))
watch(
  () => (lean.value && !props.paused ? playerAt(at.value + 1)?.url : null),
  url => url && prefetchClips([url], 'soon'),
  { immediate: true },
)
const players = computed(() => {
  const list: Player[] = []
  // On a phone the next clip waits in the storage of the device instead of in a second player.
  for (const player of [shown.value, wanted.value, lean.value ? null : playerAt(at.value + 1)])
    if (player && !list.some(item => item.url === player.url)) list.push(player)
  return list
})
// Only one set of off-air graphics. A request to jump elsewhere replaces the
// speculative load, while the current rally keeps its own overlay until the cut.
const prepareOverlay = computed(() => {
  if (wanted.value?.url !== shown.value?.url) return wanted.value?.url
  if (!shown.value || props.paused || dataSaverActive.value) return
  if (props.stops && at.value === reel.value.length - 1) return
  return playerAt(at.value + 1)?.url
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

interface LiveClip {
  restart: () => void
  goOn: () => void
  toggle: () => void
  seek: (at: number) => void
  times: () => Pick<StageTransport, 'at' | 'duration' | 'paused' | 'ended'>
}
const clips = new Map<string, LiveClip>()
const ready = new Set<string>()
/** Asked for again under a new key. */
const attempts = reactive(new Map<string, number>())
let again: ReturnType<typeof setTimeout> | undefined
let failures = 0
const cover = inject(STAGE_COVER, null)
let coming: string | null = null
/**
 * The clip that leaves the screen stands somewhere in its middle or at its end. It gets a new
 * player, which says again when it is ready: the old one is often still here as the clip that comes
 * next, has said so already, and would be waited for for ever.
 */
function put(next: Player) {
  const left = shown.value?.url
  if (left && left !== next.url) {
    ready.delete(left)
    attempts.set(left, (attempts.get(left) ?? 0) + 1)
  }
  shown.value = next
}
function bring() {
  const next = wanted.value
  if (!next || !ready.has(next.url)) return
  failures = 0
  if (shown.value?.url === next.url) {
    // Called back before it was gone.
    const clip = clips.get(next.url)
    if (clip?.times().ended) clip.restart()
    return
  }
  if (!shown.value || !cover) {
    put(next)
    return
  }
  if (coming === next.url) return
  coming = next.url
  void cover(next.rally, () => {
    coming = null
    // Somebody may have gone on meanwhile.
    const now = wanted.value
    if (now && ready.has(now.url)) put(now)
  })
}
watch(captureId, () => {
  shown.value = null
  ready.clear()
})
// A clip whose player has gone has to load again before it may be shown.
watch(players, list => {
  for (const url of ready) if (!list.some(item => item.url === url)) ready.delete(url)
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
  if (props.stops && at.value === reel.value.length - 1) {
    emit('ended')
    return
  }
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
function step(by: 1 | -1) {
  const count = reel.value.length
  const url = shown.value?.url
  if (count < 2) {
    if (url) clips.get(url)?.restart()
    return
  }
  position.value = (at.value + by + count) % count
}
function control(value: StageControl) {
  const clip = shown.value && clips.get(shown.value.url)
  if (captureId.value || !clip) return
  if (value.action === 'restart') clip.restart()
  else if (value.action === 'toggle') {
    if (clip.times().ended) clip.restart()
    else clip.toggle()
  } else if (value.action === 'seek') clip.seek(value.at)
  else step(value.action === 'next' ? 1 : -1)
}
function transport(): StageTransport {
  const times = shown.value && clips.get(shown.value.url)?.times()
  return {
    kind: captureId.value ? 'live' : 'match',
    rallyId: shown.value?.rally.id ?? null,
    at: times?.at ?? 0,
    duration: times?.duration ?? 0,
    paused: times?.paused ?? false,
    ended: times?.ended ?? false,
    part: at.value,
    parts: Math.max(1, reel.value.length),
  }
}
defineExpose({ control, transport })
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
        :standby="item.url !== shown?.url"
        :playing="item.url === shown?.url && !paused"
        :early="shown !== null"
        :rate="rate"
        @ready="onReady(item.url)"
        @failed="onFailed(item.url)"
        :overlay="
          overlay && (item.url === shown?.url || item.url === prepareOverlay)
            ? { ...overlay, rallyId: item.rally.id }
            : null
        "
        @decided="item.url === shown?.url && emit('decided')"
        @over="over(item.url)"
      />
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
