<script setup lang="ts">
import { leadingSide, rowShare, type StageTeamRow } from '~/utils/stage/stagePresentation'

/** Two teams, line by line: the longer bar and the white figure are better. A figure opens its balls. */
defineProps<{ rows: readonly StageTeamRow[]; names: { home: string; away: string } }>()
const emit = defineEmits<{ pick: [row: StageTeamRow, side: 'home' | 'away'] }>()
const SIDES = ['home', 'away'] as const
</script>

<template>
  <ul class="compare" aria-label="兩隊比較">
    <li v-for="row in rows" :key="row.label">
      <em>{{ row.label }}</em>
      <button
        v-for="side in SIDES"
        :key="side"
        type="button"
        :disabled="!row[side]"
        :class="[side, { ahead: (leadingSide(row) ?? side) === side }]"
        :aria-label="`${names[side]} ${row.label} ${row[side]}${row.unit ?? ''}`"
        @click="emit('pick', row, side)"
      >
        <b
          >{{ row[side] }}<small v-if="row.unit">{{ row.unit }}</small></b
        ><span><i :style="{ transform: `scaleX(${rowShare(row, side)})` }" /></span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.compare {
  margin: 0;
  padding: 0;
  list-style: none;
}
.compare li {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
}
.compare em {
  position: absolute;
  top: 8px;
  right: 0;
  left: 0;
  color: var(--text-2);
  font-size: var(--text-md);
  font-style: normal;
  line-height: 1.4;
  text-align: center;
  pointer-events: none;
}
.compare button {
  --kit: var(--home);
  min-width: 0;
  min-height: 62px;
  display: grid;
  align-content: end;
  gap: 5px;
  padding: 0 var(--s1) 10px;
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--t-fast) var(--ease-out);
}
.compare button.away {
  --kit: var(--away);
  text-align: right;
}
.compare button:not(:disabled):active {
  background: var(--surface-2);
}
.compare button:disabled {
  cursor: default;
}
.compare button:focus-visible {
  outline-offset: -2px;
}
.compare b {
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-strong);
  line-height: 1.1;
}
.compare .ahead {
  color: var(--text);
}
.compare .ahead b {
  font-size: var(--text-2xl);
  font-weight: var(--weight-figure);
  line-height: 0.87;
}
.compare small {
  margin-left: 2px;
  font-size: var(--text-sm);
}
.compare span {
  height: 6px;
  display: block;
  overflow: hidden;
  background: var(--surface-2);
}
/* Both bars start in the middle, where the two teams meet. */
.compare i {
  width: 100%;
  height: 100%;
  display: block;
  background: var(--kit);
  opacity: 0.5;
  transform-origin: 100% 50%;
  transition: transform var(--t-slow) var(--ease-out);
}
.compare .away i {
  transform-origin: 0 50%;
}
.compare .ahead i {
  opacity: 1;
}
@media (hover: hover) {
  .compare button:hover:not(:disabled) {
    background: var(--surface);
  }
}
/* Every line of the comparison fits one screen of a phone. */
@media (max-width: 760px) {
  .compare button {
    min-height: 52px;
    padding-bottom: 8px;
  }
  .compare em {
    top: 5px;
  }
}
</style>
