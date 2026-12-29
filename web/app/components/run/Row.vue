<script setup lang="ts">
import { Ellipsis, Trash2 } from 'lucide-vue-next'
import type { RunRow } from '~/utils/match/runList'

/** One match that is run from here: what happens now, and the four places to go. */
const props = defineProps<{ row: RunRow }>()
defineEmits<{ delete: [] }>()
const TONE = {
  live: 'live',
  lost: 'warn',
  reading: 'good',
  analysing: 'good',
  failed: 'bad',
  waiting: 'neutral',
  done: 'neutral',
} as const
const ways = computed(() => [
  { label: '標註', to: `/annotate/${props.row.id}` },
  { label: '導播台', to: { path: `/director/${props.row.id}`, query: { from: '/control' } } },
  { label: '看比賽', to: `/matches/${props.row.id}/live` },
  { label: '設定', to: `/matches/${props.row.id}/setup` },
])
const menu = ref(false)
/** The numbers stay when the last rally is done, also when nothing moves any more. */
const counted = ref(props.row.busy)
watch(
  () => props.row.busy,
  busy => {
    if (busy) counted.value = true
  },
)
const running = computed(() => ['live', 'lost'].includes(props.row.now.kind))
const points = computed(() => props.row.sides.map(side => side.points.at(-1)?.value ?? 0))
const sets = computed(() => props.row.sides.map(side => side.won))
const spoken = computed(() =>
  sets.value[0] === null ? '還沒有比分' : `局數 ${sets.value[0]} 比 ${sets.value[1]}`,
)
</script>

<template>
  <div class="run" role="group" :aria-label="row.label">
    <span class="run__now">
      <UiChip v-if="row.now.kind !== 'done'" :tone="TONE[row.now.kind]" :label="row.now.label" />
      <b v-else>{{ row.now.label }}</b>
      <small>{{ row.now.line ?? row.line }}</small>
    </span>
    <span class="run__name">
      <strong>{{ row.label }}</strong>
      <small v-if="row.note || row.legacy"
        ><b v-if="row.legacy" title="用舊模型分析，沒有 3D 球路">Legacy</b>{{ row.note }}</small
      >
    </span>
    <span class="run__score" :aria-label="spoken">
      <b v-if="sets[0] !== null">{{ sets[0] }}<i>:</i>{{ sets[1] }}</b>
      <small v-if="running && row.sides[0]?.points.length">{{ points[0] }}:{{ points[1] }}</small>
    </span>
    <RunCounts v-if="counted" :match-id="row.id" />
    <nav class="run__ways" :aria-label="`${row.label}：前往`">
      <NuxtLink v-for="way in ways" :key="way.label" :to="way.to">{{ way.label }}</NuxtLink>
    </nav>
    <UiPopover
      :open="menu"
      side="bottom"
      align="end"
      :aria-label="`${row.label}：更多`"
      @update:open="menu = $event"
    >
      <template #trigger>
        <button type="button" class="run__more" :aria-label="`${row.label}：更多`">
          <Ellipsis :size="20" />
        </button>
      </template>
      <UiButton variant="ghost" block class="run__delete" @click="((menu = false), $emit('delete'))"
        ><Trash2 :size="18" />刪除場次</UiButton
      >
    </UiPopover>
  </div>
</template>

<style scoped>
.run {
  min-height: 60px;
  display: grid;
  grid-template-areas: 'now name score found doubts ways more';
  grid-template-columns: var(--run-columns);
  align-items: center;
  column-gap: var(--s4);
  border-bottom: 1px solid var(--line);
}
@media (hover: hover) {
  .run:hover {
    background: var(--surface);
  }
}
.run small {
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.run__now,
.run__name {
  min-width: 0;
  display: grid;
  gap: 3px;
}
.run__now {
  grid-area: now;
  padding-left: var(--s2);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.run__now :deep(.ui-chip) {
  font-size: var(--text-md);
}
.run__now b {
  font-weight: var(--weight);
}
.run__name {
  grid-area: name;
}
.run__name strong {
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.run__name b {
  margin-right: var(--s2);
  color: var(--text);
  font-weight: var(--weight-strong);
}
.run__score {
  grid-area: score;
  display: grid;
  gap: 3px;
  font-family: var(--figures);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.run__score b {
  font-size: var(--text-lg);
  font-weight: var(--weight-figure);
}
.run__score i {
  padding: 0 2px;
  color: var(--text-2);
  font-style: normal;
}
.run :deep(.run-found) {
  grid-area: found;
}
.run :deep(.run-doubts) {
  grid-area: doubts;
}
.run :deep(.run-found),
.run :deep(.run-doubts) {
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}
.run :deep(.run-found) small {
  display: block;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.run :deep(.run-found) b,
.run :deep(.run-doubts) b {
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-weight: var(--weight-figure);
}
.run :deep(.run-doubts) a {
  display: inline-block;
  color: inherit;
  line-height: var(--tap);
  text-decoration: underline;
  text-decoration-color: var(--line-2);
  text-underline-offset: 5px;
}
.run__ways {
  grid-area: ways;
  display: flex;
}
.run__ways a {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  padding: 0 10px;
  border-radius: var(--r2);
  color: var(--text-2);
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
  text-decoration: none;
  white-space: nowrap;
}
.run__more {
  grid-area: more;
  width: var(--tap);
  height: var(--tap);
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--r2);
  background: none;
  color: var(--text-2);
  cursor: pointer;
}
@media (hover: hover) {
  .run:hover .run__ways a {
    color: var(--text);
  }
  .run__ways a:hover,
  .run__more:hover {
    background: var(--hover);
    color: var(--text);
  }
}
.run__ways a:focus-visible,
.run__more:focus-visible {
  outline-offset: -2px;
}
.run__delete {
  justify-content: flex-start;
  color: var(--bad);
}
@media (max-width: 900px) {
  .run {
    column-gap: var(--s2);
  }
  .run__ways a {
    padding: 0 6px;
  }
}
@media (max-width: 740px) {
  .run {
    grid-template-areas:
      'now name name more'
      'score found doubts ways';
    grid-template-columns: 128px minmax(80px, 1fr) minmax(0, 1fr) auto;
    padding-top: var(--s2);
  }
  .run__more {
    justify-self: end;
  }
  .run__score {
    justify-content: start;
    padding-left: var(--s2);
    text-align: left;
  }
  .run__ways a:last-child {
    padding-right: var(--s3);
  }
}
</style>
