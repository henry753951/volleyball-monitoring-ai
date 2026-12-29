<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { ReportFigure } from '~/utils/scout/scoutReport'

/** The few figures that matter. Every one opens the balls it was counted from. */
defineProps<{ figures: readonly ReportFigure[] }>()
const emit = defineEmits<{ pick: [key: string] }>()
</script>

<template>
  <div class="figures" :style="{ '--n': figures.length }">
    <button
      v-for="item in figures"
      :key="item.key"
      type="button"
      :disabled="!item.count"
      @click="emit('pick', item.key)"
    >
      <span>{{ item.label }}<ChevronRight :size="16" aria-hidden="true" /></span>
      <b
        >{{ item.value }}<em>{{ item.unit }}</em></b
      >
      <small
        ><i v-for="part in item.parts" :key="part.label" :class="part.tone"
          >{{ part.label }} {{ part.count }}</i
        ></small
      >
    </button>
  </div>
</template>

<style scoped>
.figures {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  gap: var(--s2);
}
.figures button {
  min-width: 0;
  min-height: 112px;
  display: grid;
  align-content: center;
  gap: 2px;
  padding: var(--s2) var(--s2) var(--s2) var(--s4);
  border: 0;
  border-radius: var(--r2);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--t-fast) var(--ease-out);
}
.figures button:active {
  background: var(--surface-3);
}
.figures button:disabled {
  cursor: default;
}
.figures button:focus-visible {
  outline-offset: -2px;
}
.figures span {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--text-2);
  font-size: var(--text-md);
  white-space: nowrap;
}
.figures b {
  font-family: var(--figures);
  font-size: var(--text-3xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.05;
}
.figures em {
  margin-left: 4px;
  color: var(--text-2);
  font-family: system-ui, sans-serif;
  font-size: var(--text-base);
  font-style: normal;
  font-weight: var(--weight);
}
.figures small {
  min-height: 1.4em;
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  color: var(--text-2);
  font-size: var(--text-sm);
}
.figures i {
  font-style: normal;
  white-space: nowrap;
}
.figures .good {
  color: var(--good);
}
.figures .bad {
  color: var(--bad);
}
@media (hover: hover) {
  .figures button:hover:not(:disabled) {
    background: var(--surface-2);
  }
}
@media (max-width: 760px) {
  .figures {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .figures button {
    min-height: 82px;
    padding-left: var(--s3);
  }
  .figures b {
    font-size: var(--text-2xl);
  }
}
</style>
