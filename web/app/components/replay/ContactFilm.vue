<script setup lang="ts">
import { Pause, Play, StepBack, StepForward, LocateFixed, Repeat2 } from 'lucide-vue-next'
import { titles, type ContactRow, type Pair } from '~/utils/replay/contactComparison'
import { boxesAt, trailAt } from '~/utils/stage/stageOverlay'
import { resolveFrameFromTimeline, resolveFrameFromRate } from '~/utils/media/overlayFrameTimeline'
import { coachEventReplayWindow } from '~/utils/coach/coachEventReplay'

const props = defineProps<{ row: ContactRow; pair: Pair }>()
const film = useTemplateRef<HTMLVideoElement>('film')
const copy = useTemplateRef<HTMLCanvasElement>('copy')
const mode = ref('both')
const modes = computed(() => [
  { value: 'both', label: '疊合' },
  { value: 'split', label: '並排' },
  { value: 'before', label: titles[props.pair[0]] },
  { value: 'after', label: titles[props.pair[1]] },
  { value: 'none', label: '原片' },
])
const speed = ref('0.5')
const speeds = ['0.25', '0.5', '1'].map(value => ({ value, label: value + '×' }))
const playing = ref(false)
const ready = ref(false)
const failed = ref(false)
const time = ref(props.row.timeUs / 1e6)
/** Both versions lie on the clip of the original; the other clips may start a little apart from it. */
const { replay, error, pending, retry } = useRallyReplay(
  computed(() => props.row.results.original?.rally ?? null),
)
const { src, reload } = useClipSource(() => replay.value?.clip?.url ?? null)
const segment = computed(() =>
  coachEventReplayWindow(
    String(Math.max(0, Math.round(props.row.timeUs))),
    replay.value?.clip?.duration_us,
    1.25,
    1.25,
  ),
)
const rect = { x: 0, y: 0, width: 1920, height: 1080 }
type Side = 'before' | 'after'
function useLayer(place: 0 | 1) {
  const result = computed(() => props.row.results[props.pair[place]])
  const frame = ref(Math.max(0, result.value?.frame ?? 0))
  const chunks = useAnalysisFrameChunks(() => result.value?.run ?? null, frame)
  function move(seconds: number) {
    const m = chunks.manifest.value
    if (!m) return
    const us = Math.round(seconds * 1e6) + (result.value?.shiftUs ?? 0)
    const t = m.frame_timing
    frame.value =
      us < 0
        ? -1
        : t
          ? resolveFrameFromTimeline(String(us), t.clip_time_us, t.clip_end_time_us)
          : resolveFrameFromRate(String(us), m.video.fps, m.video.total_frames)
  }
  /** Where the picture after or before this one begins, in seconds of the film. */
  function neighbour(amount: number) {
    const m = chunks.manifest.value
    if (!m || frame.value < 0) return null
    const index = Math.max(0, Math.min(Number(m.video.total_frames) - 1, frame.value + amount))
    const us = m.frame_timing?.clip_time_us[index]
    const at = us ? Number(us) / 1e6 : (index * m.video.fps.den) / m.video.fps.num
    return at - (result.value?.shiftUs ?? 0) / 1e6
  }
  const drawing = computed(() => {
    const chunk = chunks.currentChunk.value
    if (!chunk || frame.value < 0) return null
    const track = result.value?.track ?? null
    const paths = trailAt(chunks.nearby.value, frame.value, rect)
    const last = paths.at(-1)?.at(-1)
    return {
      box:
        track === null
          ? undefined
          : boxesAt(chunk, frame.value, rect).find(b => b.trackId === track),
      paths: paths.map(path => path.map(p => p.x + ',' + p.y).join(' ')),
      ball: last?.frame === frame.value ? last : null,
    }
  })
  return { result, chunks, drawing, move, neighbour }
}
const layers = { before: useLayer(0), after: useLayer(1) }
const nameOf = (side: Side) => titles[props.pair[side === 'before' ? 0 : 1]]
const visible = computed(() =>
  (['before', 'after'] as const).filter(side => ['both', 'split', side].includes(mode.value)),
)
const layerStatus = computed(() =>
  visible.value
    .flatMap(side => {
      const { result, chunks } = layers[side]
      if (result.value?.state === 'waiting') return nameOf(side) + '：分析中'
      if (result.value?.state === 'missed') return nameOf(side) + '：沒抓到這一下'
      return chunks.error.value ? nameOf(side) + '：畫不出來' : []
    })
    .join('　'),
)
function paint(seconds: number) {
  const v = film.value
  if (!v || !ready.value) return
  time.value = seconds
  layers.before.move(seconds)
  layers.after.move(seconds)
  if (copy.value && v.readyState >= 2) copy.value.getContext('2d')?.drawImage(v, 0, 0, 1920, 1080)
}
let tick = 0
let raf = 0
function stopTick() {
  if (tick) film.value?.cancelVideoFrameCallback?.(tick)
  cancelAnimationFrame(raf)
  raf = tick = 0
}
let excerpt = false
function advance() {
  stopTick()
  const v = film.value
  if (!v || v.paused) return
  const update = (at: number) => {
    if (v.paused) return
    paint(at)
    if (excerpt && at >= segment.value.endSeconds - 0.001) v.pause()
    else advance()
  }
  if (v.requestVideoFrameCallback)
    tick = v.requestVideoFrameCallback((_, meta) => update(meta.mediaTime))
  else raf = requestAnimationFrame(() => update(v.currentTime))
}
function seek(at: number) {
  const v = film.value
  if (!v || !ready.value) return
  v.pause()
  v.currentTime = Math.min(Math.max(at, 0), Math.max(0, v.duration - 0.001))
  paint(v.currentTime)
}
function anchor() {
  // Seek inside the sample, avoiding browser rounding to the preceding frame.
  seek(segment.value.eventSeconds + 0.002)
}
function step(amount: number) {
  const at =
    layers.before.neighbour(amount) ?? layers.after.neighbour(amount) ?? time.value + amount / 60
  seek(at + 0.002)
}
async function play(fromStart = false) {
  const v = film.value
  if (!v || !ready.value) return
  if (!fromStart && !v.paused) {
    v.pause()
    return
  }
  if (fromStart || v.ended) v.currentTime = segment.value.startSeconds
  excerpt = fromStart
  v.playbackRate = Number(speed.value)
  try {
    await v.play()
  } catch (e) {
    if ((e as Error).name !== 'AbortError') failed.value = true
  }
}
function loaded() {
  ready.value = true
  anchor()
}
function onPlay() {
  playing.value = true
  advance()
}
function reloadVideo() {
  failed.value = false
  retry()
  reload()
  film.value?.load()
}
function pause() {
  playing.value = false
  stopTick()
}
function reset() {
  film.value?.pause()
  pause()
  time.value = props.row.timeUs / 1e6
  ready.value = false
  failed.value = false
}
watch(src, reset, { flush: 'sync' })
watch(
  () => props.row,
  () => anchor(),
  { flush: 'post' },
)
watch(
  [mode, layers.before.chunks.manifest, layers.after.chunks.manifest],
  () => paint(film.value?.currentTime ?? 0),
  { flush: 'post' },
)
watch(speed, rate => {
  if (film.value) film.value.playbackRate = Number(rate)
})
onBeforeUnmount(stopTick)
</script>
<template>
  <section class="player">
    <div class="tools">
      <UiTabs v-model="mode" as="filter" aria-label="看法" :options="modes" />
      <div v-if="mode !== 'split'" class="legend">
        <span v-for="side in visible" :key="side" :class="side">{{ nameOf(side) }}</span>
      </div>
    </div>
    <div class="stage" :class="{ split: mode === 'split' }">
      <div class="picture">
        <video
          v-if="src"
          ref="film"
          :key="src"
          :src="src"
          muted
          playsinline
          preload="auto"
          @loadedmetadata="loaded"
          @seeked="paint(film?.currentTime ?? 0)"
          @play="onPlay"
          @pause="pause"
          @ended="pause"
          @error="failed = true"
          @click="play()"
        />
        <canvas v-if="mode === 'split'" ref="copy" width="1920" height="1080" @click="play()" />
        <template v-if="ready">
          <div v-if="mode === 'split'" class="split-labels">
            <span class="before">{{ nameOf('before') }}</span
            ><span class="after">{{ nameOf('after') }}</span>
          </div>
          <svg
            v-for="side in visible"
            :key="side"
            :class="side"
            viewBox="0 0 1920 1080"
            aria-hidden="true"
          >
            <g
              v-if="layers[side].drawing.value"
              fill="none"
              stroke="currentColor"
              :stroke-width="side === 'before' ? 5 : 4"
              :stroke-dasharray="side === 'before' ? '13 8' : undefined"
            >
              <polyline
                v-for="(line, i) in layers[side].drawing.value?.paths"
                :key="i"
                :points="line"
                stroke-width="3.5"
              />
              <rect
                v-if="layers[side].drawing.value?.box"
                :x="layers[side].drawing.value?.box?.x"
                :y="layers[side].drawing.value?.box?.y"
                :width="layers[side].drawing.value?.box?.width"
                :height="layers[side].drawing.value?.box?.height"
                rx="4"
              />
              <circle
                v-if="layers[side].drawing.value?.ball"
                :cx="layers[side].drawing.value?.ball?.x"
                :cy="layers[side].drawing.value?.ball?.y"
                :r="side === 'before' ? 26 : 18"
              />
            </g>
          </svg>
        </template>
        <div v-if="failed || error || (!pending && replay && !replay.clip)" class="message">
          <UiButton variant="secondary" @click="reloadVideo">重試</UiButton>
        </div>
        <div v-else-if="!ready" class="message">載入影片中…</div>
        <div v-else-if="layerStatus" class="notice">{{ layerStatus }}</div>
      </div>
    </div>
    <div class="scrub">
      <div>
        <i
          :style="{
            left:
              (100 * segment.eventSeconds) / (Number(replay?.clip?.duration_us) / 1e6 || 1) + '%',
          }"
        ></i>
        <input
          aria-label="影片位置"
          type="range"
          min="0"
          :max="Number(replay?.clip?.duration_us || 0) / 1e6"
          step="0.001"
          :value="time"
          :disabled="!ready"
          @input="seek(Number(($event.target as HTMLInputElement).value))"
        />
      </div>
      <span>{{ time.toFixed(2) }} 秒</span>
    </div>
    <div class="transport">
      <UiIconButton
        variant="primary"
        :label="playing ? '暫停' : '播放'"
        :disabled="!ready"
        @click="play()"
        ><Pause v-if="playing" /><Play v-else
      /></UiIconButton>
      <UiIconButton label="上一格" :disabled="!ready" @click="step(-1)"><StepBack /></UiIconButton>
      <UiIconButton label="下一格" :disabled="!ready" @click="step(1)"
        ><StepForward
      /></UiIconButton>
      <UiButton variant="ghost" :disabled="!ready" @click="anchor"
        ><LocateFixed />擊球瞬間</UiButton
      >
      <UiButton variant="ghost" :disabled="!ready" @click="play(true)"><Repeat2 />重看</UiButton>
      <div class="speed">
        <UiSelect v-model="speed" aria-label="播放速度" :options="speeds" />
      </div>
    </div>
  </section>
</template>
<style scoped>
.player {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  min-height: 0;
  font-size: var(--text-sm);
}
.tools,
.transport,
.scrub,
.legend,
.legend span {
  display: flex;
  align-items: center;
}
.tools,
.transport,
.scrub {
  gap: var(--s2);
  padding: 6px 14px;
}
.tools {
  justify-content: space-between;
  flex-wrap: wrap;
}
.legend {
  gap: 15px;
}
.before {
  color: var(--chalk);
}
.after {
  color: var(--ball);
}
.legend span:before {
  content: '';
  width: 22px;
  margin-right: 6px;
  border-top: 2px solid;
}
.legend .before:before {
  border-top-style: dashed;
}
.stage {
  background: black;
  display: grid;
  place-items: center;
  container-type: size;
}
.picture {
  position: relative;
  width: min(100cqw, 177.7778cqh);
  aspect-ratio: 16/9;
}
.picture > * {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.picture svg {
  pointer-events: none;
  filter: drop-shadow(0 1px 2px var(--ink));
}
.split .picture {
  width: min(100cqw, 355.5556cqh);
  aspect-ratio: 32/9;
}
.split .picture :is(video, canvas, svg) {
  width: 50%;
}
.split .picture :is(canvas, svg.after) {
  left: 50%;
}
.picture .split-labels {
  display: grid;
  grid-template-columns: 1fr 1fr;
  pointer-events: none;
  align-items: start;
  justify-items: end;
}
.split-labels span {
  margin: 6px;
  padding: 2px 7px;
  background: var(--scrim);
  border-radius: var(--r1);
}
.message {
  display: grid;
  place-content: center;
  background: var(--ink);
}
.picture .notice {
  inset: auto auto 0 0;
  width: auto;
  height: auto;
  background: var(--ink);
  padding: 5px;
}
.scrub {
  font-variant-numeric: tabular-nums;
  color: var(--text-2);
  font-size: var(--text-xs);
  padding-block: 4px 0;
}
.scrub div {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
}
.scrub i {
  position: absolute;
  background: var(--ball);
  width: 2px;
  height: 18px;
  pointer-events: none;
}
input {
  width: 100%;
  height: 24px;
  accent-color: var(--chalk);
}
.transport {
  gap: var(--s1);
}
.transport > * {
  flex: none;
}
.transport :deep(.ui-button) {
  padding-inline: 10px;
}
.transport .speed {
  width: 84px;
  margin-left: auto;
}
.transport :deep(svg) {
  width: 17px;
  height: 17px;
}
@media (max-width: 760px) {
  .stage {
    height: auto;
    aspect-ratio: 16/9;
  }
  .stage.split,
  .split .picture {
    width: 100%;
    aspect-ratio: 8/9;
  }
  .split .picture :is(video, canvas, svg) {
    width: 100%;
    height: 50%;
  }
  .split .picture :is(canvas, svg.after) {
    left: 0;
    top: 50%;
  }
  .picture .split-labels {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr 1fr;
  }
  .tools,
  .transport,
  .scrub {
    padding-inline: 8px;
  }
  .transport {
    gap: 0;
  }
  .transport :deep(.ui-button) {
    padding-inline: 6px;
  }
  .transport :deep(.ui-button--ghost:not(.ui-icon-button) svg) {
    display: none;
  }
  .transport .speed {
    width: 84px;
  }
}
</style>
