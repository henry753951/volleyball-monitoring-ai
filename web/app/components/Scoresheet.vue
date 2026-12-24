<script setup lang="ts">
import { isLongRally, type StagePoint } from '~/utils/stageHighlights'

/**
 * A set as the scorer writes it: one box per rally, holding the new score of the side that won
 * it. Home points sit high and away points low, so runs show up as steps.
 */
defineProps<{
  points: readonly StagePoint[]
  /** Rallies that can be picked; the others are still being worked on. */
  enabled?: ReadonlySet<string>
  state?: (rallyId: string) => Record<string, boolean>
}>()
const emit = defineEmits<{ pick: [rallyId: string] }>()
function describe(point: StagePoint) {
  return `第 ${point.ordinal} 回合，${point.home} 比 ${point.away}，${point.contacts} 次觸球`
}
</script>

<template>
  <ol class="sheet">
    <li v-for="point in points" :key="point.rallyId">
      <button
        type="button"
        :class="[point.winner ?? 'open', state?.(point.rallyId)]"
        :disabled="enabled && !enabled.has(point.rallyId)"
        :aria-label="describe(point)"
        @click="emit('pick', point.rallyId)"
      >
        <b>{{ point.winner ? point[point.winner] : '?' }}</b>
        <small>{{ point.ordinal }}</small>
        <i v-if="isLongRally(point)" />
      </button>
    </li>
  </ol>
</template>

<style scoped>
.sheet {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--sheet-box, 46px), 1fr));
  gap: 6px 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.sheet button {
  position: relative;
  width: 100%;
  min-width: 0;
  height: 64px;
  display: block;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 3px;
  background: var(--sheet-cell, var(--ink-2));
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.sheet button::before {
  position: absolute;
  right: 0;
  left: 0;
  height: 3px;
  background: var(--kit, transparent);
  content: '';
}
.sheet button.home {
  --kit: var(--home);
}
.sheet button.away {
  --kit: var(--away);
}
.sheet button.home::before {
  top: 0;
}
.sheet button.away::before {
  bottom: 0;
}
@media (hover: hover) {
  .sheet button:hover:not(:disabled) {
    background: var(--sheet-hover, var(--ink-3));
  }
}
.sheet button.next {
  background: color-mix(in srgb, var(--next) 14%, var(--ink-2));
  box-shadow: inset 0 0 0 2px var(--next);
}
.sheet button.air {
  background: color-mix(in srgb, var(--onair) 16%, var(--ink-2));
  box-shadow: inset 0 0 0 2px var(--onair);
}
.sheet button.current {
  box-shadow: inset 0 0 0 2px currentColor;
}
.sheet button.faded {
  opacity: 0.22;
}
.sheet button:disabled {
  opacity: 0.35;
  cursor: default;
}
.sheet button:focus-visible {
  outline: 2px solid var(--ball) !important;
}
.sheet b {
  position: absolute;
  right: 0;
  left: 0;
  font-family: var(--figures);
  font-size: 1.12rem;
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  line-height: 1;
  text-align: center;
}
.sheet .home b {
  top: 12px;
}
.sheet .away b {
  bottom: 12px;
}
.sheet .open b {
  top: 23px;
}
.sheet small {
  position: absolute;
  right: 0;
  left: 0;
  color: var(--sheet-note, var(--mist));
  font-size: 0.66rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  text-align: center;
}
.sheet .home small,
.sheet .open small {
  bottom: 9px;
}
.sheet .away small {
  top: 9px;
}
.sheet i {
  position: absolute;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ball);
}
.sheet .home i {
  bottom: 11px;
}
.sheet .away i {
  top: 11px;
}
</style>
