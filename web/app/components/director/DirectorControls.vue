<script setup lang="ts">
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { DirectorStatusState } from '~/composables/useDirectorStatus'
import { sameScene } from '~/lib/stageLink'
import { showShare } from '~/utils/directorStatus'

const props = defineProps<{
  desk: DirectorDesk
  status: DirectorStatusState
  nextLabel: string
  asked: boolean
  canOpen: boolean
  /** A live source is on, not the match played back. */
  live?: boolean
}>()
const emit = defineEmits<{ take: [] }>()
const { link } = props.desk
const { clip, waiting } = props.status
const layers = useAiLayers()
const LAYERS = [
  { key: 'ball', label: '球路', hint: 'B' },
  { key: 'boxes', label: '球員框', hint: 'P' },
  { key: 'names', label: '名字', hint: 'N' },
] as const
const CORNERS = [
  { value: 'left', label: '左上' },
  { value: 'right', label: '右上' },
  { value: 'off', label: '關' },
] as const
const corner = computed(() => (link.cue.value.scorebug ? link.cue.value.corner : 'off'))
/** The audience sees it already; pressing changes nothing. */
const already = computed(
  () => props.desk.air.value !== null && sameScene(props.desk.air.value, props.desk.next.value),
)

const loading = computed(() => clip.value.state === 'loading' || waiting.value)
const button = computed(() => {
  if (!link.connected.value) {
    if (!props.asked) return { title: '播出', note: '確認大螢幕中', warn: false }
    return props.canOpen
      ? { title: '開啟大螢幕', note: '開好就能播出', warn: false }
      : { title: '大螢幕未開啟', note: '要在同一台電腦上開啟', warn: false }
  }
  if (waiting.value) return { title: '等影片載入', note: '載好會自動播出', warn: true }
  if (clip.value.state === 'failed')
    return { title: '播出', note: '這段影片讀不到，請換一段', warn: true }
  if (clip.value.state === 'loading')
    return {
      title: '播出',
      note: `影片載入 ${showShare(clip.value.progress)}，載好才會播出`,
      warn: true,
    }
  return {
    title: already.value ? '已在播出' : '播出',
    note: props.nextLabel,
    warn: false,
  }
})
const off = computed(() => !link.connected.value && (!props.asked || !props.canOpen))
/** Layers are drawn from the analysis, which a live picture does not have yet. */
const onReplay = computed(() => {
  const kind = props.desk.air.value?.kind
  return kind === 'rally' || kind === 'reel' || props.desk.air.value === null || !props.live
})
</script>

<template>
  <section class="controls" aria-label="播出">
    <button
      type="button"
      class="take"
      :class="{ warn: button.warn, already: already && !button.warn }"
      :disabled="off"
      @click="emit('take')"
    >
      <strong>{{ button.title }}</strong>
      <span aria-live="polite">{{ button.note }}</span>
      <i
        v-if="loading"
        :style="{ transform: `scaleX(${Math.max(0.02, clip.progress)})` }"
        aria-hidden="true"
      />
    </button>
    <div class="options">
      <label class="switch"
        ><span>AI 圖層<small v-if="!onReplay">直播畫面沒有</small></span
        ><UiSwitch v-model="layers.on.value" aria-label="AI 圖層" aria-keyshortcuts="a"
      /></label>
      <label class="switch"
        ><span>自動回放</span
        ><UiSwitch
          :model-value="link.cue.value.autoReplay"
          aria-label="自動回放"
          @update:model-value="desk.setAutoReplay($event)"
      /></label>
    </div>
    <div class="layers" :class="{ dim: !layers.on.value }" role="group" aria-label="圖層內容">
      <button
        v-for="item in LAYERS"
        :key="item.key"
        type="button"
        :aria-pressed="layers[item.key].value"
        :aria-keyshortcuts="item.hint"
        :disabled="!layers.on.value"
        @click="layers[item.key].value = !layers[item.key].value"
      >
        {{ item.label }}
      </button>
    </div>
    <div class="corner">
      <span id="corner-label">角落比分</span>
      <div class="layers" role="group" aria-labelledby="corner-label">
        <button
          v-for="item in CORNERS"
          :key="item.value"
          type="button"
          :aria-pressed="corner === item.value"
          @click="desk.setCorner(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.controls {
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--s1);
}
.take {
  position: relative;
  height: clamp(52px, 8dvh, 72px);
  min-height: 52px;
  flex: 0 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  overflow: hidden;
  padding: 0 var(--s3);
  border: 0;
  border-radius: var(--r2);
  background: var(--fill);
  color: var(--on-fill);
  font: inherit;
  cursor: pointer;
  transition: transform var(--t-press) ease-out;
}
.take:active:not(:disabled) {
  transform: scale(0.98);
}
.take strong {
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  line-height: var(--leading-tight);
}
.take span {
  max-width: 100%;
  overflow: hidden;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.take:disabled {
  background: var(--surface-2);
  color: var(--text-2);
  cursor: default;
}
/* Pressing it now does not change the picture at once. */
.take.warn,
.take.already {
  background: var(--surface-2);
  color: var(--text);
}
.take.warn {
  box-shadow: inset 0 0 0 1px var(--warn);
}
.take.warn span {
  color: var(--warn);
}
.take i {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 4px;
  background: var(--warn);
  transform-origin: 0 50%;
  transition: transform var(--t-slow) linear;
}
.switch {
  min-width: 0;
  min-height: var(--tap);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  font-size: var(--text-sm);
  white-space: nowrap;
  cursor: pointer;
}
.switch small {
  display: block;
  color: var(--text-2);
  font-size: var(--text-xs);
  line-height: 1.2;
}
.layers {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
}
.layers button {
  min-height: var(--tap);
  padding: 0 var(--s1);
  border: 0;
  background: var(--surface);
  box-shadow: inset 0 -3px 0 transparent;
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-sm);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--t-fast) ease-out,
    color var(--t-fast) ease-out,
    opacity var(--t-fast) ease-out;
}
.layers button:first-child {
  border-radius: var(--r2) 0 0 var(--r2);
}
.layers button:last-child {
  border-radius: 0 var(--r2) var(--r2) 0;
}
.layers button[aria-pressed='true'] {
  background: var(--chosen);
  color: var(--text);
  font-weight: var(--weight-strong);
}
.layers.dim button {
  opacity: 0.42;
  cursor: default;
}
.options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s3);
}
.corner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--s3);
  font-size: var(--text-sm);
  white-space: nowrap;
}
@media (max-aspect-ratio: 1 / 1) {
  .take {
    height: 72px;
  }
}
</style>
