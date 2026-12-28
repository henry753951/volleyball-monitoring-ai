<script setup lang="ts">
import { rallyName } from '~/utils/rallyName'
import type { CoachPlayerActionEvent } from '~/utils/coachPlayerActions'
import { hitVar } from '~/utils/hitColors'

/** Every hit of the chosen player, two next to each other when there is room. */
const props = defineProps<{ events: CoachPlayerActionEvent[]; activeId: string | null }>()
const emit = defineEmits<{
  select: [event: CoachPlayerActionEvent]
  focus: [event: CoachPlayerActionEvent | null]
}>()

const FIRST = 24
const all = ref(false)
const shown = computed(() => (all.value ? props.events : props.events.slice(0, FIRST)))
watch(
  () => props.events[0]?.id,
  () => (all.value = false),
)

const OUTCOMES = { won: '成功', lost: '失敗', unknown: '未判定' } as const
/** A finger that scrolls the list also "enters" rows; only a mouse points at one. */
function point(event: PointerEvent, hit: CoachPlayerActionEvent | null) {
  if (event.pointerType === 'mouse') emit('focus', hit)
}
</script>

<template>
  <section class="hits">
    <header>
      <h2>每一球</h2>
      <span>點一下，上面就播</span>
    </header>
    <div class="hits__rows">
      <UiRow
        v-for="hit in shown"
        :key="hit.id"
        button
        chevron
        :title="hit.actionLabel"
        :active="activeId === hit.id"
        @pointerenter="point($event, hit)"
        @pointerleave="point($event, null)"
        @click="emit('select', hit)"
      >
        <template #lead
          ><i class="hits__kind" :style="{ background: hitVar(hit.actionKey) }"
        /></template>
        <span class="hits__copy"
          ><b>{{ hit.actionLabel }}</b
          ><span>第 {{ hit.setNumber }} 局 {{ rallyName(hit.rallyOrdinal) }}</span></span
        >
        <template #trail
          ><span class="hits__outcome" :data-outcome="hit.outcome">{{
            OUTCOMES[hit.outcome]
          }}</span></template
        >
      </UiRow>
    </div>
    <UiButton v-if="shown.length < events.length" variant="secondary" block @click="all = true"
      >再看 {{ events.length - shown.length }} 球</UiButton
    >
  </section>
</template>

<style scoped>
.hits header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: var(--s2);
  border-bottom: 1px solid var(--line);
}
.hits h2 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.hits header span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.hits__rows {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: var(--s5);
  margin-bottom: var(--s4);
}
.hits__rows :deep(.ui-row) {
  padding-left: var(--s2);
  border-bottom: 1px solid var(--line);
}
.hits__kind {
  width: 9px;
  height: 9px;
  flex: none;
  border-radius: 50%;
}
.hits__copy {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  white-space: nowrap;
}
.hits__copy b {
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.hits__copy span {
  color: var(--text-2);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.hits__outcome {
  color: var(--text-2);
  font-size: var(--text-md);
}
.hits__outcome[data-outcome='won'] {
  color: var(--good);
  font-weight: var(--weight-strong);
}
.hits__outcome[data-outcome='lost'] {
  color: var(--bad);
  font-weight: var(--weight-strong);
}
@media (max-width: 1000px) {
  .hits__rows {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
