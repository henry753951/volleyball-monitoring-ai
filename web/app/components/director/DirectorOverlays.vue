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
    <label
      ><span>AI 圖層</span><UiSwitch v-model="on" aria-label="AI 圖層" aria-keyshortcuts="a"
    /></label>
    <fieldset :disabled="!on">
      <label
        ><span>3D 小球場</span
        ><UiSwitch v-model="court" :disabled="!on" aria-label="3D 小球場" aria-keyshortcuts="c"
      /></label>
      <div v-if="on && court" class="in">
        <UiTabs v-model="courtSize" as="filter" :options="SIZES" aria-label="小球場大小" />
        <UiTabs v-model="courtPlace" as="filter" :options="COURT_PLACES" aria-label="小球場位置" />
      </div>
      <label
        ><span>球速</span
        ><UiSwitch v-model="speed" :disabled="!on" aria-label="球速" aria-keyshortcuts="v"
      /></label>
      <div v-if="on && speed" class="in">
        <span>發球大字的位置</span>
        <UiTabs v-model="speedPlace" as="filter" :options="SPEED_PLACES" aria-label="球速位置" />
      </div>
      <label
        ><span>場地追蹤線</span
        ><UiSwitch v-model="lines" :disabled="!on" aria-label="場地追蹤線" aria-keyshortcuts="f"
      /></label>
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
      <div v-if="on" class="over__line">
        <span>精華標示</span>
        <UiTabs v-model="reelHits" as="filter" :options="REEL_HITS" aria-label="精華標示" />
      </div>
    </fieldset>
    <div class="over__row">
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
  </div>
</template>

<style scoped>
.over {
  width: 300px;
  display: grid;
  gap: 2px;
  font-size: var(--text-sm);
}
fieldset {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  border: 0;
}
.over :deep(label),
.over__row,
.over__line,
.in {
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
}
/* Belongs to the switch above it. */
.in {
  padding-left: var(--s4);
  color: var(--text-2);
}
fieldset:disabled {
  color: var(--text-2);
}
.over__row {
  margin-top: var(--s2);
  padding-top: var(--s2);
  border-top: 1px solid var(--line);
}
</style>
