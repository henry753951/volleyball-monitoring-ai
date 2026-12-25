<script setup lang="ts">
/** The last minute of one figure. A gap is a second without a measurement. */
const props = defineProps<{ values: readonly (number | null)[]; label: string; top?: number }>()
const SECONDS = 60
const WIDTH = 120
const HEIGHT = 28
const path = computed(() => {
  const top = props.top ?? Math.max(1, ...props.values.map(value => value ?? 0)) * 1.1
  const start = SECONDS - props.values.length
  let pen = 'M'
  return props.values
    .map((value, index) => {
      if (value === null) {
        pen = 'M'
        return ''
      }
      const x = ((start + index) / (SECONDS - 1)) * WIDTH
      const y = HEIGHT - 1 - Math.min(1, value / top) * (HEIGHT - 2)
      const step = `${pen}${x.toFixed(1)} ${y.toFixed(1)}`
      pen = 'L'
      return step
    })
    .join('')
})
</script>

<template>
  <svg
    :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
    preserveAspectRatio="none"
    role="img"
    :aria-label="label"
  >
    <path :d="`M0 ${HEIGHT - 0.5}H${WIDTH}`" class="base" />
    <path v-if="path" :d="path" />
  </svg>
</template>

<style scoped>
svg {
  width: 100%;
  height: 28px;
  display: block;
}
path {
  fill: none;
  stroke: var(--text);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}
.base {
  stroke: var(--line);
}
</style>
