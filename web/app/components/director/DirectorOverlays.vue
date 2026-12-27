<script setup lang="ts">
/** What lies on the picture of the match, and where. It works at once, also on air. */
defineProps<{
  corner: string
  corners: readonly { value: string; label: string }[]
}>()
const emit = defineEmits<{ 'update:corner': [value: string] }>()
const layers = useAiLayers()
const { on, court, ball, names, boxes, speed, courtSize, courtPlace, speedPlace, lines, reelHits } =
  layers
const SIZES = [
  { value: 'small', label: '小' },
  { value: 'medium', label: '中' },
  { value: 'large', label: '大' },
]
const COURT_PLACES = [
  { value: 'top', label: '上面' },
  { value: 'bottom', label: '下面' },
]
const REEL_HITS = [
  { value: 'deciding', label: '得分那下' },
  { value: 'all', label: '每一下' },
  { value: 'none', label: '不標' },
]
const SPEED_PLACES = [
  { value: 'bottom', label: '下面' },
  { value: 'middle', label: '中間' },
]
</script>

<template>
  <div class="over">
    <DirectorPlaybackModes class="play-modes" />
    <slot name="playback" />
    <section>
      <label
        ><b>AI 圖層</b><UiSwitch v-model="on" aria-label="AI 圖層" aria-keyshortcuts="a"
      /></label>
      <label
        ><span>3D 小球場</span
        ><UiSwitch v-model="court" :disabled="!on" aria-label="3D 小球場" aria-keyshortcuts="c"
      /></label>
      <div :inert="!on || !court" class="in">
        <UiTabs v-model="courtSize" as="filter" :options="SIZES" aria-label="小球場大小" />
        <UiTabs v-model="courtPlace" as="filter" :options="COURT_PLACES" aria-label="小球場位置" />
      </div>
    </section>
    <section>
      <label
        ><span>場地追蹤線</span
        ><UiSwitch v-model="lines" :disabled="!on" aria-label="場地追蹤線" aria-keyshortcuts="f"
      /></label>
      <label
        ><span>球速</span
        ><UiSwitch v-model="speed" :disabled="!on" aria-label="球速" aria-keyshortcuts="v"
      /></label>
      <div :inert="!on || !speed" class="in">
        <span>發球大字</span>
        <UiTabs v-model="speedPlace" as="filter" :options="SPEED_PLACES" aria-label="球速位置" />
      </div>
    </section>
    <section>
      <label
        ><span>球的軌跡</span
        ><UiSwitch v-model="ball" :disabled="!on" aria-label="球的軌跡" aria-keyshortcuts="b"
      /></label>
      <label
        ><span>碰球的人顯示名字</span
        ><UiSwitch v-model="names" :disabled="!on" aria-label="顯示名字" aria-keyshortcuts="n"
      /></label>
      <label
        ><span>框出全部球員</span
        ><UiSwitch v-model="boxes" :disabled="!on" aria-label="框出全部球員" aria-keyshortcuts="p"
      /></label>
    </section>
    <footer>
      <div :inert="!on">
        <span>精華標示</span>
        <UiTabs v-model="reelHits" as="filter" :options="REEL_HITS" aria-label="精華標示" />
      </div>
      <div>
        <span>角落比分</span
        ><UiTabs
          :model-value="corner"
          as="filter"
          :options="corners"
          aria-label="角落比分"
          @update:model-value="emit('update:corner', $event as string)"
        />
      </div>
      <slot />
    </footer>
    <MotionControls class="motion-desk" scope="stage" @activate="on = true" />
  </div>
</template>

<style scoped>
/* Wide and low: it opens below the picture that is being changed, not over it. */
.play-modes {
  grid-column: 1 / -1;
  padding: 0 var(--s2) var(--s3);
  margin-bottom: var(--s2);
  border-bottom: 1px solid var(--line);
}
.motion-desk {
  grid-column: 1/-1;
  margin-top: var(--s2);
}
.over {
  max-height: min(66dvh, var(--reka-popover-content-available-height, 66dvh) - 20px);
  overflow: auto;
  width: min(800px, 92vw);
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0 var(--s6);
  font-size: var(--text-sm);
}
.over :deep(label),
.over > section:not(.play-modes) > div,
.over footer > div {
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
}
.over :deep(.ui-tabs__trigger) {
  min-height: 30px;
  padding: 0 10px;
  font-size: var(--text-sm);
}
/* Belongs to the switch above it. */
.in {
  color: var(--text-2);
}
[inert] {
  opacity: 0.4;
}
.over footer {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s6);
  margin-top: var(--s2);
  padding-top: var(--s2);
  border-top: 1px solid var(--line);
}
@media (max-width: 900px) {
  .over {
    grid-template-columns: minmax(0, 1fr);
    width: min(600px, 100vw - 48px);
    overscroll-behavior: contain;
  }
}
</style>
