<script setup lang="ts">
import { Pause, Play } from 'lucide-vue-next'
import type { RallyStory } from '~/utils/match/rallyStory'

/** The live picture with everything since the start of the stream: it can be pulled back. */
const props = defineProps<{
  captureId: string
  /** When capture time zero was, to place the rallies. */
  startedAt: string | null
  stories: readonly RallyStory[]
  sides?: {
    left: { side: 'home' | 'away'; name: string }
    right: { side: 'home' | 'away'; name: string }
  } | null
}>()
const emit = defineEmits<{ live: [value: boolean]; delay: [value: number | null] }>()
const src = useLiveManifest(() => props.captureId)
const feed = useTemplateRef<{
  away: boolean
  range: () => {
    start: number
    end: number
    at: number
    paused: boolean
    shownAt: number | null
  } | null
  seek: (at: number) => void
  toggle: () => void
  goLive: () => void
}>('feed')
const running = ref(false)
const played = ref(false)
const now = shallowRef<{
  start: number
  end: number
  at: number
  paused: boolean
  shownAt: number | null
} | null>(null)
const away = computed(() => Boolean(now.value && feed.value?.away))
/** Where the finger is while it drags; the picture follows when it lets go. */
const dragged = ref<number | null>(null)
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => (timer = setInterval(() => (now.value = feed.value?.range() ?? null), 250)))
onBeforeUnmount(() => clearInterval(timer))

const share = (at: number) => {
  const range = now.value
  return range && range.end > range.start
    ? Math.min(1, Math.max(0, (at - range.start) / (range.end - range.start)))
    : 1
}
const position = computed(() => (now.value ? share(dragged.value ?? now.value.at) : 1))
const behind = computed(() =>
  now.value ? Math.max(0, now.value.end - (dragged.value ?? now.value.at)) : 0,
)
const behindText = computed(() => {
  const seconds = Math.round(behind.value)
  return `−${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})
/** The rallies on the line, so a coach pulls back to one and not to a pause. */
const marks = computed(() => {
  const range = now.value
  const origin = Date.parse(props.startedAt ?? '')
  if (!range?.shownAt || !Number.isFinite(origin)) return []
  const zero = range.at - (range.shownAt - origin) / 1_000
  return props.stories.flatMap(story => {
    if (story.startUs === null || story.endUs === null) return []
    const from = share(zero + story.startUs / 1_000_000)
    const to = share(zero + story.endUs / 1_000_000)
    return to > from ? [{ id: story.rallyId, side: story.side, left: from, width: to - from }] : []
  })
})
function drag(event: Event) {
  const range = now.value
  if (!range) return
  dragged.value =
    range.start + Number((event.target as HTMLInputElement).value) * (range.end - range.start)
}
function drop() {
  const at = dragged.value
  dragged.value = null
  if (at === null || !now.value) return
  // Let go at the very end: that is live again.
  if (now.value.end - at < 3) feed.value?.goLive()
  else feed.value?.seek(at)
}
function onPlaying(value: boolean) {
  running.value = value
  if (value) played.value = true
  emit('live', value)
}
defineExpose({
  toggle: () => feed.value?.toggle(),
  step: (by: -1 | 1) => now.value && feed.value?.seek(now.value.at + by * 10),
  goLive: () => feed.value?.goLive(),
})
</script>

<template>
  <section class="live surface-dark" aria-label="直播">
    <div class="live__media">
      <StageFeed
        v-if="src"
        ref="feed"
        :src="src"
        on-air
        dvr
        @playing="onPlaying"
        @delay="emit('delay', away ? null : ($event?.totalS ?? null))"
      />
      <MatchSideNames v-if="sides && played" :left="sides.left" :right="sides.right" />
      <p v-if="!played" class="live__word">正在連接直播</p>
      <p v-else-if="!running && !away" class="live__word" role="status">
        直播訊號中斷，正在重新連接
      </p>
    </div>
    <div class="live__line">
      <div class="live__track">
        <i
          v-for="mark in marks"
          :key="mark.id"
          :class="mark.side"
          :style="{ left: `${mark.left * 100}%`, width: `max(2px, ${mark.width * 100}%)` }"
        /><b :style="{ left: `${position * 100}%` }" />
        <input
          type="range"
          min="0"
          max="1"
          step="0.0001"
          :value="position"
          :disabled="!now"
          aria-label="往回拉"
          :aria-valuetext="away ? `比直播晚 ${behindText.slice(1)}` : '直播'"
          @input="drag"
          @change="drop"
        />
      </div>
    </div>
    <div class="live__bar" role="group" aria-label="播放控制">
      <UiIconButton
        variant="primary"
        :label="now?.paused ? '播放' : '暫停'"
        :disabled="!now"
        @click="feed?.toggle()"
        ><Play v-if="now?.paused" :size="20" fill="currentColor" /><Pause
          v-else
          :size="20"
          fill="currentColor"
      /></UiIconButton>
      <UiButton v-if="away || dragged !== null" variant="secondary" @click="feed?.goLive()"
        ><i class="live__dot" />回直播<em>{{ behindText }}</em></UiButton
      >
      <span v-else class="live__now"><i class="live__dot on" />直播<slot name="delay" /></span>
      <slot name="bar" />
    </div>
  </section>
</template>

<style scoped>
.live {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}
.live__media {
  --feed-fit: contain;
  position: relative;
  min-height: 0;
  flex: 1;
  overflow: hidden;
  background: #000;
}
.live__word {
  position: absolute;
  top: 50%;
  left: 50%;
  margin: 0;
  padding: 6px 12px;
  border-radius: var(--r1);
  background: #0b0d10cc;
  font-size: var(--text-md);
  transform: translate(-50%, -50%);
}
.live__line {
  height: 48px;
  flex: none;
  display: grid;
  align-items: center;
  padding: 0 var(--s4);
}
.live__track {
  position: relative;
  height: var(--tap);
}
.live__track::before {
  position: absolute;
  top: 19px;
  right: 0;
  left: 0;
  height: 6px;
  border-radius: 2px;
  background: var(--surface-2);
  content: '';
}
.live__track > i {
  position: absolute;
  top: 19px;
  height: 6px;
  background: var(--line-2);
}
.live__track > i.home {
  background: var(--home);
}
.live__track > i.away {
  background: var(--away);
}
.live__track > b {
  position: absolute;
  z-index: 1;
  top: 12px;
  width: 4px;
  height: 20px;
  border-radius: 2px;
  background: var(--fill);
  box-shadow: 0 0 0 2px var(--bg);
  pointer-events: none;
  transform: translateX(-2px);
}
.live__track input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.live__track:has(input:focus-visible) > b {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
}
.live__bar {
  min-height: 52px;
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s3) var(--s1);
}
.live__now {
  display: flex;
  align-items: center;
  gap: var(--s2);
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.live__dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--text-2);
}
.live__dot.on {
  background: var(--onair);
}
.live em {
  color: var(--text-2);
  font-style: normal;
  font-variant-numeric: tabular-nums;
}
</style>
