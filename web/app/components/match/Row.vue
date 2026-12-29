<script setup lang="ts">
import { MonitorPlay } from 'lucide-vue-next'
import { SET_COLUMNS, type MatchListRow } from '~/utils/match/matchList'

/** One match in the list; every match has the same row, whatever its state. */
defineProps<{ row: MatchListRow }>()
</script>

<template>
  <div class="match">
    <NuxtLink
      :to="`/matches/${row.id}/live`"
      class="match__open"
      :aria-label="row.spoken"
      @pointerdown="prefetchMatch(row.id, 'summary')"
    >
      <span class="match__state">
        <UiChip v-if="row.status.kind === 'live'" tone="live" :label="row.status.label" />
        <b v-else>{{ row.status.label }}</b>
        <small>{{ row.line }}<i v-if="row.legacy"> · Legacy</i></small>
      </span>
      <template v-for="(side, index) in row.sides" :key="side.key">
        <strong :style="{ '--side': index }" :class="{ lost: side.lost }">{{ side.name }}</strong>
        <em :style="{ '--side': index }" :class="{ lost: side.lost }">{{ side.won ?? '–' }}</em>
        <span
          v-for="n in SET_COLUMNS"
          :key="n"
          class="match__set"
          :style="{ '--side': index }"
          :class="{
            taken: side.points[n - 1]?.taken,
            open: side.points[n - 1]?.open,
            none: !side.points[n - 1],
          }"
          >{{ side.points[n - 1]?.value }}</span
        >
      </template>
      <span class="match__note"
        ><b v-if="row.legacy" title="用舊模型分析，沒有 3D 球路">Legacy</b
        ><span>{{ row.note }}</span></span
      >
    </NuxtLink>
    <UiButton
      variant="ghost"
      class="match__desk"
      :to="{ path: `/director/${row.id}`, query: { from: '/' } }"
      :aria-label="`${row.label}：導播台`"
      ><MonitorPlay :size="18" /><span>導播台</span></UiButton
    >
  </div>
</template>

<style scoped>
.match {
  --desk: 116px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--desk);
  align-items: center;
  border-bottom: 1px solid var(--line);
  transition: background-color var(--t-fast) ease-out;
}
.match__open {
  min-width: 0;
  height: 88px;
  display: grid;
  grid-template-columns: var(--match-columns);
  grid-template-rows: 26px 26px;
  align-content: center;
  align-items: center;
  color: inherit;
  text-decoration: none;
}
@media (hover: hover) {
  .match:hover {
    background: var(--hover);
  }
  .match:hover .match__desk {
    color: var(--text);
  }
}
.match:has(.match__open:active) {
  background: var(--surface-3);
}
.match__open:focus-visible {
  outline-offset: -2px;
}
.match__state {
  grid-row: 1 / 3;
  display: grid;
  gap: 5px;
  padding-left: var(--s2);
  font-size: var(--text-md);
  line-height: 1.35;
}
.match__state b {
  font-weight: var(--weight);
}
.match__state :deep(.ui-chip) {
  font-size: var(--text-md);
}
.match__state small {
  color: var(--text-2);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.match strong {
  grid-column: 2;
  grid-row: calc(var(--side) + var(--first, 1));
  overflow: hidden;
  padding-right: var(--s4);
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.match em,
.match__set {
  grid-row: calc(var(--side) + var(--first, 1));
  font-family: var(--figures);
  font-style: normal;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  text-align: right;
}
.match em {
  grid-column: 4;
  font-size: var(--text-xl);
  font-weight: var(--weight-figure);
}
.match__set {
  color: var(--text-2);
  font-size: var(--text-base);
}
.match__set.taken {
  color: var(--text);
  font-weight: var(--weight-figure);
}
.match__set.open {
  color: var(--text);
}
.match .lost {
  color: var(--text-2);
}
.match strong.lost {
  font-weight: var(--weight);
}
.match__note {
  grid-area: 1 / 3 / 3 / 4;
  min-width: 0;
  padding-right: var(--s4);
  color: var(--text-2);
  font-size: var(--text-md);
  line-height: 1.45;
}
.match__note b {
  display: block;
  color: var(--text);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
}
/* On a phone the note is not shown, so the word moves to the state. */
.match__state i {
  display: none;
  font-style: normal;
}
.match__note span {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.match__desk {
  justify-self: end;
  margin-right: 0;
  color: var(--text-2);
  font-weight: var(--weight);
}
.match__desk:focus-visible {
  color: var(--text);
}
@media (max-width: 1000px) {
  .match {
    --desk: 52px;
  }
  .match__desk span {
    display: none;
  }
  .match__desk {
    width: var(--tap);
    padding: 0;
  }
}
@media (max-width: 760px) {
  .match__open {
    --first: 2;
    height: 104px;
    grid-template-rows: 22px 26px 26px;
  }
  .match__state {
    grid-area: 1 / 1 / 2 / -1;
    display: flex;
    align-items: baseline;
    gap: var(--s3);
    padding: 0;
  }
  .match strong {
    grid-column: 1;
    padding-right: var(--s2);
    font-size: var(--text-base);
  }
  .match em {
    grid-column: 2;
  }
  .match__set {
    font-size: var(--text-md);
  }
  .match__note {
    display: none;
  }
  .match__state i {
    display: inline;
  }
}
</style>
