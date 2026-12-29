<script setup lang="ts">
import { X } from 'lucide-vue-next'
import type { LookState } from '~/composables/director/useLook'
import { lookWhy } from '~/utils/director/lookWhy'
import { lookHints, toggleLook, type LookKey } from '~/utils/director/scenarios'

/** Everything the analysis knows about a rally, with one switch each. */
const props = defineProps<{ state: LookState }>()
const emit = defineEmits<{ close: [] }>()
const { look, solo } = props.state
const { groups, off } = useLookParts(props.state, () => undefined)
const shown = computed(() => groups.value.flatMap(group => group.parts).filter(part => part.on))
const master = computed({
  get: () => look.value.layers.on,
  set: on => props.state.edit({ ...look.value, layers: { ...look.value.layers, on } }),
})
/** A finger has nothing to hover with; there the press itself says it. */
function touch(event: PointerEvent, key: LookKey) {
  if (event.pointerType === 'mouse') solo.value = key
}
onBeforeUnmount(() => (solo.value = null))
</script>

<template>
  <section class="results" aria-label="AI 判斷" data-own-enter>
    <header>
      <strong>AI 判斷</strong>
      <small :class="{ hint: solo }">{{
        solo ? lookHints[solo] : off ? '全部關閉' : `顯示 ${shown.length} 種`
      }}</small>
      <UiSwitch v-model="master" aria-label="全部 AI 圖層" aria-keyshortcuts="a" />
      <UiIconButton label="收起" @click="emit('close')"><X :size="17" /></UiIconButton>
    </header>
    <div class="results__groups" @pointerleave="solo = null">
      <div
        v-for="(group, index) in groups"
        :key="group.name"
        class="results__group"
        :class="{ wide: group.parts.length > 5 }"
        :style="{ '--i': index }"
      >
        <h3>{{ group.name }}</h3>
        <UiTooltip
          v-for="part in group.parts"
          :key="part.key"
          :content="lookWhy[part.key]"
          :delay="700"
          side="bottom"
          ><LookSwitch
            :label="part.label"
            :on="part.on && !off"
            :lit="part.lit"
            :disabled="!part.usable"
            :class="{ solo: solo === part.key }"
            @pointerenter="touch($event, part.key)"
            @click="state.edit(toggleLook(look, part.key, 'stage'))"
        /></UiTooltip>
      </div>
    </div>
  </section>
</template>

<style scoped>
.results {
  container-type: inline-size;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
header {
  height: 36px;
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
}
header strong {
  font-size: var(--text-md);
}
header small {
  margin-right: auto;
  color: var(--text-2);
  font-size: var(--text-xs);
}
header small.hint {
  color: var(--text);
}
header :deep(.ui-button) {
  width: 30px;
  min-width: 30px;
  height: 30px;
  min-height: 30px;
}
.results__groups {
  min-height: 0;
  display: grid;
  flex: 1;
  align-content: start;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0 8px;
  overflow: hidden auto;
  scrollbar-width: thin;
}
.results__group {
  min-width: 0;
  display: grid;
  align-content: start;
  animation: group-in 420ms var(--ease-out) backwards;
  animation-delay: calc(var(--i) * 40ms);
}
/* The longest kind takes two columns, so that nothing has to be scrolled. */
.wide {
  grid-column: span 2;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 6px;
}
.wide h3 {
  grid-column: 1 / -1;
}
h3 {
  margin: 0;
  padding: 0 8px 2px;
  color: var(--text-2);
  font-size: var(--text-xs);
  font-weight: var(--weight-strong);
}
@container (max-width: 560px) {
  .results__groups {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px 10px;
  }
}
@keyframes group-in {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .results__group {
    animation: none;
  }
}
</style>
