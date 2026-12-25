<script setup lang="ts">
import {
  ScrollAreaCorner,
  ScrollAreaRoot,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from 'reka-ui'

withDefaults(defineProps<{ horizontal?: boolean }>(), { horizontal: false })
</script>

<template>
  <ScrollAreaRoot class="scroll-area" :class="{ horizontal }" type="hover">
    <ScrollAreaViewport class="scroll-area__viewport"><slot /></ScrollAreaViewport>
    <ScrollAreaScrollbar
      class="scroll-area__bar"
      :class="horizontal ? 'horizontal' : 'vertical'"
      :orientation="horizontal ? 'horizontal' : 'vertical'"
    >
      <ScrollAreaThumb class="scroll-area__thumb" />
    </ScrollAreaScrollbar>
    <ScrollAreaCorner />
  </ScrollAreaRoot>
</template>

<style scoped>
.scroll-area {
  position: relative;
  min-height: 0;
  overflow: hidden;
}
.scroll-area :deep(.scroll-area__viewport) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: auto;
  min-height: 0;
  border-radius: inherit;
}
.scroll-area.horizontal :deep(.scroll-area__viewport) {
  position: relative;
  inset: auto;
  height: auto;
}
.scroll-area :deep(.scroll-area__bar) {
  z-index: 20;
  display: flex;
  touch-action: none;
  user-select: none;
  pointer-events: auto;
  padding: 0;
  transition: opacity 140ms ease;
}
.scroll-area :deep(.scroll-area__bar[data-state='hidden']) {
  pointer-events: none;
}
.scroll-area :deep(.scroll-area__bar.vertical) {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 5px;
}
.scroll-area :deep(.scroll-area__bar.horizontal) {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 5px;
  flex-direction: column;
}
.scroll-area :deep(.scroll-area__thumb) {
  position: relative;
  flex: 1;
  border-radius: var(--r-round);
  background: color-mix(in srgb, var(--text-2) 60%, transparent);
}
.scroll-area :deep(.scroll-area__thumb)::before {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 100%;
  height: 100%;
  transform: translate(-50%, -50%);
  content: '';
}
</style>
