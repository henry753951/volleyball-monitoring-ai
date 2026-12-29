<script setup lang="ts">
/** One piece for each ball: what is counted can be seen, and what it was by its colour. */
export interface Unit {
  color: string
  /** Counted, but nothing came of it. */
  hollow?: boolean
}
defineProps<{ units: readonly Unit[]; at?: number }>()
</script>

<template>
  <span class="units" aria-hidden="true">
    <i
      v-for="(unit, index) in units"
      :key="index"
      :class="{ hollow: unit.hollow }"
      :style="{ '--unit': unit.color, '--n': index, '--row': at ?? 0 }"
    />
  </span>
</template>

<style scoped>
.units {
  width: 100%;
  height: 100%;
  display: flex;
  gap: 7px;
}
/* The lean of the doors between two pictures. */
i {
  max-width: 30px;
  min-width: 5px;
  flex: 1 1 0;
  background: var(--unit);
  transform: skewX(-8.4deg);
  animation: drop 0.34s calc(0.2s + var(--row) * 0.09s + var(--n) * 0.035s)
    cubic-bezier(0.2, 1.3, 0.4, 1) both;
}
.hollow {
  background: none;
  box-shadow: inset 0 0 0 3px color-mix(in srgb, var(--unit) 60%, transparent);
}
@keyframes drop {
  from {
    opacity: 0;
    transform: translateY(-34px) skewX(-8.4deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  i {
    animation: none;
  }
}
</style>
