<script setup lang="ts">
import { fitText } from '~/utils/stage/stageText'

/** A line of text that always fits its width, by narrower letters first. */
const props = withDefaults(
  defineProps<{ text: string; size: number; width: number; weight?: number; widest?: number }>(),
  { weight: 850, widest: 112 },
)
const widths = useTextWidths(() => props.text, props.weight)
const fitted = computed(() => fitText(widths.value, props.size, props.width, props.widest))
</script>

<template>
  <span
    class="fit"
    :style="{
      fontSize: `${fitted.size}px`,
      fontStretch: `${fitted.stretch}%`,
      fontWeight: weight,
    }"
    >{{ text }}</span
  >
</template>

<style scoped>
.fit {
  display: block;
  line-height: 1;
  white-space: pre;
}
</style>
