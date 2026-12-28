<script setup lang="ts">
import { Pause, Play, StepBack, StepForward, LocateFixed, Repeat2 } from 'lucide-vue-next'
import {
  titles,
  revisedBox,
  type ContactBoxes,
  type ContactRow,
  type Pair,
  type Version,
} from '~/utils/contactComparison'
import { boxesAt, trailAt } from '~/utils/stageOverlay'
import { resolveFrameFromTimeline, resolveFrameFromRate } from '~/utils/overlayFrameTimeline'
import { coachEventReplayWindow } from '~/utils/coachEventReplay'

const props = defineProps<{ row: ContactRow; pair: Pair }>()
const film = useTemplateRef<HTMLVideoElement>('film')
const copy = useTemplateRef<HTMLCanvasElement>('copy')
const mode = ref<'both' | 'split' | 'before' | 'after' | 'none'>('both')
const modes = computed(() => ({
  both: '疊合',
  split: '並排',
  before: titles[props.pair[0]],
  after: titles[props.pair[1]],
  none: '原片',
}))
const speed = ref(0.5)
const playing = ref(false)
const ready = ref(false)
const failed = ref(false)
const time = ref(props.row.timeUs / 1e6)
const { replay, error, pending, retry } = useRallyReplay(computed(() => props.row.updated.rally))
const { src, reload } = useClipSource(() => replay.value?.clip?.url ?? null)
const point = computed(() =>
  replay.value?.submission.key_points.find(p => p.sequence_index === props.row.seq),
)
const mismatch = computed(
  () =>
    replay.value &&
    (replay.value.analysis?.id !== props.row.updated.run ||
      !point.value?.clip_time_us ||
      Number(point.value.clip_frame_index) !== props.row.frame),
)
const segment = computed(() =>
  coachEventReplayWindow(
    point.value?.clip_time_us ?? '0',
    replay.value?.clip?.duration_us,
    1.25,
    1.25,
  ),
)
const frame = ref(props.row.frame)
const rect = { x: 0, y: 0, width: 1920, height: 1080 }
function useLayer(version: Exclude<Version, 'revised'>) {
  const chunks = useAnalysisFrameChunks(() => props.row[version].run, frame)
  const drawing = computed(() => {
    const chunk = chunks.currentChunk.value
    if (!chunk) return null
    const box = boxesAt(chunk, frame.value, rect).find(b => b.trackId === props.row[version].track)
    const paths = trailAt(chunks.nearby.value, frame.value, rect)
    const last = paths.at(-1)?.at(-1)
    return {
      box,
      paths: paths.map(path => path.map(p => p.x + ',' + p.y).join(' ')),
      ball: last?.frame === frame.value ? last : null,
    }
  })
  return { chunks, drawing }
}
const original = useLayer('original')
const updated = useLayer('updated')
// The rule replay repairs tracks. Its IDs never index a saved analysis.
const boxes = shallowRef<ContactBoxes>()
const boxError = ref(false)
watch(
  () => (props.row.revised && props.pair[1] === 'revised' ? props.row.updated.rally : null),
  async (rally, _, cleanup) => {
    boxes.value = undefined
    boxError.value = false
    if (!rally || !import.meta.client) return
    const cancel = new AbortController()
    cleanup(() => cancel.abort())
    try {
      const value = await $fetch<ContactBoxes>(`/experiments/files/boxes-${rally}.json`, {
        signal: cancel.signal,
      })
      if (!cancel.signal.aborted) boxes.value = value
    } catch {
      if (!cancel.signal.aborted) boxError.value = true
    }
  },
  { immediate: true },
)
const revised = {
  chunks: updated.chunks,
  drawing: computed(() => ({
    box: revisedBox(boxes.value, props.row, frame.value),
    paths: updated.drawing.value?.paths,
    ball: updated.drawing.value?.ball,
  })),
}
const layers = { original, updated, revised }
const manifest = updated.chunks.manifest
const visible = computed(() =>
  props.pair.filter(
    (_, i) =>
      mode.value === 'both' ||
      mode.value === 'split' ||
      mode.value === (i === 0 ? 'before' : 'after'),
  ),
)
const layerStatus = computed(() =>
  visible.value
    .filter(k => layers[k].chunks.error.value || (k === 'revised' && boxError.value))
    .map(k => titles[k])
    .join('、'),
)
function paint(seconds: number) {
  const v = film.value
  if (!v || !ready.value) return
  time.value = seconds
  const m = manifest.value
  const us = String(Math.round(seconds * 1e6))
  if (m) {
    const t = m.frame_timing
    const at = t
      ? resolveFrameFromTimeline(us, t.clip_time_us, t.clip_end_time_us)
      : resolveFrameFromRate(us, m.video.fps, m.video.total_frames)
    frame.value = at
  }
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
  const m = manifest.value
  if (!m) return
  const index = Math.max(
    0,
    Math.min(
      Number(m.video.total_frames) - 1,
      (frame.value < 0 ? Number(m.video.total_frames) : frame.value) + amount,
    ),
  )
  const us = m.frame_timing?.clip_time_us[index]
  seek((us ? Number(us) / 1e6 : (index * m.video.fps.den) / m.video.fps.num) + 0.002)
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
  v.playbackRate = speed.value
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
  frame.value = props.row.frame
}
watch(src, reset, { flush: 'sync' })
watch(
  () => props.row,
  () => {
    frame.value = props.row.frame
    anchor()
  },
  { flush: 'post' },
)
watch([mode, manifest], () => paint(film.value?.currentTime ?? 0), { flush: 'post' })
watch(speed, rate => {
  if (film.value) film.value.playbackRate = rate
})
onBeforeUnmount(stopTick)
</script>
<template>
  <section class="player">
    <div class="tools">
      <div class="options" aria-label="比較方式">
        <button
          v-for="(label, key) in modes"
          :key="key"
          :aria-pressed="mode === key"
          @click="mode = key"
        >
          {{ label }}
        </button>
      </div>
      <div v-if="mode !== 'split'" class="legend">
        <span v-for="k in visible" :key="k" :class="k === pair[0] ? 'before' : 'after'">{{
          titles[k]
        }}</span>
      </div>
    </div>
    <div class="stage" :class="{ split: mode === 'split' }">
      <div class="picture">
        <video
          v-if="src && !mismatch"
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
        <template v-if="ready && !mismatch">
          <div v-if="mode === 'split'" class="split-labels">
            <span class="before">{{ titles[pair[0]] }}</span
            ><span class="after">{{ titles[pair[1]] }}</span>
          </div>
          <svg
            v-for="k in visible"
            :key="k"
            :class="[k, k === pair[0] ? 'before' : 'after']"
            viewBox="0 0 1920 1080"
            aria-hidden="true"
          >
            <g
              v-if="layers[k].drawing.value"
              fill="none"
              stroke="currentColor"
              :stroke-width="k === pair[0] ? 5 : 4"
              :stroke-dasharray="k === pair[0] ? '13 8' : undefined"
            >
              <polyline
                v-for="(line, i) in layers[k].drawing.value?.paths"
                :key="i"
                :points="line"
                stroke-width="3.5"
              />
              <rect
                v-if="layers[k].drawing.value?.box"
                v-bind="layers[k].drawing.value?.box"
                rx="4"
              />
              <circle
                v-if="layers[k].drawing.value?.ball"
                :cx="layers[k].drawing.value?.ball?.x"
                :cy="layers[k].drawing.value?.ball?.y"
                :r="k === pair[0] ? 26 : 18"
              />
            </g>
          </svg>
        </template>
        <div v-if="mismatch" class="message">這球的分析已更新，請重新匯入對照資料。</div>
        <div
          v-else-if="failed || error || (!pending && replay && !src && !replay.clip)"
          class="message"
        >
          <button @click="reloadVideo">重試載入回放</button>
        </div>
        <div v-else-if="!ready" class="message">載入影片中…</div>
        <div v-else-if="layerStatus" class="notice">{{ layerStatus }}圖層讀取失敗</div>
      </div>
    </div>
    <div class="scrub">
      <span>{{ time.toFixed(2) }} 秒</span>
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
      <span>第 {{ frame + 1 }} 幀</span>
    </div>
    <div class="transport">
      <button :disabled="!ready" @click="play()" :aria-label="playing ? '暫停' : '播放'">
        <Pause v-if="playing" /><Play v-else />
      </button>
      <button :disabled="!manifest || !ready" title="上一幀" aria-label="上一幀" @click="step(-1)">
        <StepBack />
      </button>
      <button :disabled="!manifest || !ready" title="下一幀" aria-label="下一幀" @click="step(1)">
        <StepForward />
      </button>
      <button :disabled="!ready" @click="anchor"><LocateFixed />觸球幀</button>
      <button :disabled="!ready" @click="play(true)"><Repeat2 />重看前後</button>
      <select v-model="speed" aria-label="播放速度">
        <option v-for="n in [0.25, 0.5, 1]" :key="n" :value="n">{{ n }}×</option>
      </select>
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
.options,
.legend,
.legend span,
button {
  display: flex;
  align-items: center;
}
.tools,
.transport,
.scrub {
  gap: 8px;
  padding: 6px 14px;
  flex-wrap: wrap;
}
.tools {
  justify-content: space-between;
}
.options {
  background: var(--surface);
  padding: 3px;
  border-radius: 8px;
}
button,
select {
  min-height: 34px;
  padding: 0 10px;
  border-radius: 5px;
  gap: 6px;
  white-space: nowrap;
}
button:hover,
select {
  background-color: var(--hover);
}
button[aria-pressed='true'] {
  background: var(--chosen);
  font-weight: 600;
}
button:disabled {
  opacity: 0.4;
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
  gap: 3px;
}
.transport select {
  margin-left: auto;
}
.transport button:first-child {
  background: var(--fill);
  color: var(--on-fill);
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
    gap: 4px;
  }
  button,
  select {
    padding: 0 6px;
  }
  .legend {
    gap: 8px;
    font-size: 12px;
  }
  .legend span:before {
    width: 12px;
  }
  .transport button:nth-last-child(-n + 3) svg {
    display: none;
  }
}
</style>
