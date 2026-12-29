<script setup lang="ts">
/** A plain white volleyball: three seams that meet, and one more in every third. */
defineProps<{ size?: number }>()
const THIRDS = [0, 120, 240]
</script>

<template>
  <svg class="ball" viewBox="-50 -50 100 100" :width="size" :height="size" aria-hidden="true">
    <circle r="48" fill="#fff" />
    <g fill="none" stroke="#8b96a3" stroke-width="3" stroke-linecap="round">
      <g v-for="turn in THIRDS" :key="turn" :transform="`rotate(${turn})`">
        <path d="M0 0C-2 -19 8 -37 26 -40.3" />
        <path d="M17.5 10.5C11 -7 20 -22 41.5 -24" />
      </g>
      <circle r="48" />
    </g>
  </svg>
</template>

<style scoped>
.ball {
  display: block;
}
</style>
