<script setup lang="ts">
/**
 * The place of what is still on its way. It appears after 150 ms, so a quick answer never blinks.
 * `rows` list lines, `sheet` score sheet boxes, `strip` the score strip, `panel` one area.
 */
withDefaults(
  defineProps<{
    shape?: 'rows' | 'sheet' | 'strip' | 'panel'
    count?: number
    /** Height of one row, for a list that is not 56px. */
    row?: string
    label?: string
  }>(),
  { shape: 'rows', count: 6, row: 'var(--row)', label: '載入中' },
)
</script>

<template>
  <div
    class="ui-skeleton"
    :class="`ui-skeleton--${shape}`"
    :style="{ '--skeleton-row': row }"
    role="status"
    :aria-label="label"
  >
    <template v-if="shape === 'rows'"
      ><div v-for="n in count" :key="n" class="ui-skeleton__row">
        <i class="is-number" /><i :style="{ width: `${[46, 34, 52, 40, 30][n % 5]}%` }" /><i
          class="is-figure"
        /></div
    ></template>
    <template v-else-if="shape === 'sheet'"
      ><i v-for="n in count" :key="n" class="ui-skeleton__cell"
    /></template>
    <template v-else-if="shape === 'strip'"
      ><i class="is-team" /><i class="is-score" /><i class="is-team"
    /></template>
    <i v-else class="ui-skeleton__panel" />
  </div>
</template>

<style scoped>
.ui-skeleton {
  min-width: 0;
  animation: ui-skeleton-show var(--t-base) 150ms ease-out both;
}
.ui-skeleton i {
  display: block;
  border-radius: var(--r1);
  background: var(--surface-2);
  animation: ui-skeleton-breathe 1.2s 400ms ease-in-out infinite alternate;
}
.ui-skeleton__row {
  height: var(--skeleton-row);
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s3) 0 var(--s4);
}
.ui-skeleton__row i {
  height: 14px;
}
.ui-skeleton__row .is-number {
  width: 22px;
  flex: none;
}
.ui-skeleton__row .is-figure {
  width: 34px;
  height: 20px;
  flex: none;
  margin-left: auto;
}
.ui-skeleton--sheet {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}
.ui-skeleton__cell {
  width: 50px;
  height: 64px;
}
.ui-skeleton--strip {
  min-height: 64px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--s5);
}
.ui-skeleton--strip .is-team {
  width: 40%;
  height: 20px;
}
.ui-skeleton--strip .is-team:first-child {
  justify-self: end;
}
.ui-skeleton--strip .is-score {
  width: 132px;
  height: 44px;
}
.ui-skeleton--panel {
  height: 100%;
  min-height: 160px;
  display: grid;
}
.ui-skeleton__panel {
  border-radius: var(--r2);
}
@keyframes ui-skeleton-show {
  from {
    opacity: 0;
  }
}
@keyframes ui-skeleton-breathe {
  to {
    opacity: 0.55;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-skeleton i {
    animation: none;
  }
}
</style>
