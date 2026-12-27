<script setup lang="ts">
import { directorView, directorViews } from '~/utils/directorPlayback'

defineProps<{ note?: string }>()
const opts = useMotionSettings('stage')
const { on } = useAiLayers()
const first = computed(() => directorView(on.value ? opts.value.view : 'video'))
function select(view: (typeof directorViews)[number]['value']) {
  opts.value.view = view
  if (view !== 'video') on.value = true
}
function highlight(enabled: boolean) {
  opts.value.autoHighlight = enabled
  if (enabled) on.value = true
}
</script>

<template>
  <section class="modes" aria-label="導播播放方式">
    <div class="mode">
      <div class="mode-title"><strong>第一次</strong><span>完整片段</span></div>
      <div role="group" aria-label="第一次播放畫面" class="choices">
        <button
          v-for="item in directorViews"
          :key="item.value"
          type="button"
          :aria-pressed="first.value === item.value"
          @click="select(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>
    <div class="mode">
      <label class="mode-title">
        <strong>第二次</strong><span>自動精華</span>
        <UiSwitch
          :model-value="on && opts.autoHighlight"
          aria-label="第二次自動精華"
          @update:model-value="highlight"
        />
      </label>
      <div v-if="on && opts.autoHighlight" role="group" aria-label="第二次播放速度" class="choices">
        <button
          v-for="rate in [0.25, 0.4, 0.5, 1]"
          :key="rate"
          type="button"
          :aria-pressed="opts.rate === rate"
          @click="opts.rate = rate"
        >
          {{ rate }}×
        </button>
      </div>
      <label v-if="on && opts.autoHighlight" class="mode-title">
        <span>擊球時切換 3D 環繞</span>
        <UiSwitch
          :model-value="opts.orbitHighlight !== false"
          aria-label="擊球時切換 3D 環繞"
          @update:model-value="opts.orbitHighlight = $event"
        />
      </label>
    </div>
    <div class="sequence" aria-label="播放順序" aria-live="polite">
      <span>{{ first.label }}</span>
      <template v-if="on && opts.autoHighlight">
        <span aria-hidden="true">→</span><span>放大 {{ opts.rate }}×</span>
        <template v-if="opts.orbitHighlight !== false"
          ><span aria-hidden="true">→</span><span>3D 環繞</span></template
        >
      </template>
    </div>
    <p v-if="note" role="status">{{ note }}</p>
  </section>
</template>

<style scoped>
.modes {
  display: grid;
  gap: 8px 20px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 245px), 1fr));
  min-width: 0;
  font-size: var(--text-sm);
  line-height: 1.5;
}
.mode-title {
  display: flex;
  min-height: 38px;
  gap: 8px;
  align-items: center;
}
.mode-title span {
  margin-right: auto;
  color: var(--text-2);
}
.choices {
  display: flex;
  gap: 4px;
}
.choices button {
  flex: 1;
  color: var(--text);
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 6px 2px;
  min-height: 36px;
  white-space: nowrap;
  font: inherit;
  cursor: pointer;
}
.choices button[aria-pressed='true'] {
  color: var(--on-fill);
  background: var(--fill);
  font-weight: var(--weight-strong);
}
.sequence,
.modes p {
  grid-column: 1 / -1;
  margin: 0;
}
.sequence {
  display: flex;
  gap: var(--s2);
  align-items: center;
  flex-wrap: wrap;
  background: var(--surface);
  border-radius: var(--r2);
  padding: 10px 12px;
}
.sequence [aria-hidden] {
  color: var(--text-2);
}
@media (pointer: coarse) {
  .choices button,
  .mode-title {
    min-height: 44px;
  }
}
</style>
