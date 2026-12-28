<script setup lang="ts">
/** The line between the monitors and the pictures below: drag it, or use the arrow keys. */
const height = defineModel<number>({ required: true })
const props = defineProps<{ min: number; max: number; usual: number }>()
const dragging = ref(false)
const fit = (value: number) => Math.round(Math.max(props.min, Math.min(props.max, value)))
let from = { y: 0, height: 0 }
function start(event: PointerEvent) {
  if (event.button) return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  from = { y: event.clientY, height: height.value }
  dragging.value = true
}
function move(event: PointerEvent) {
  if (dragging.value) height.value = fit(from.height + from.y - event.clientY)
}
const STEP = 16
function key(event: KeyboardEvent) {
  const by = { ArrowUp: STEP, ArrowDown: -STEP }[event.key]
  if (by === undefined) return
  // The desk itself moves through the rallies with the arrows.
  event.stopPropagation()
  event.preventDefault()
  height.value = fit(height.value + by)
}
</script>

<template>
  <div
    class="handle"
    :class="{ dragging }"
    role="separator"
    tabindex="0"
    aria-orientation="horizontal"
    aria-label="調整下面卡片的高度"
    title="上下拖調整大小，按兩下還原"
    :aria-valuenow="height"
    :aria-valuemin="min"
    :aria-valuemax="max"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="dragging = false"
    @pointercancel="dragging = false"
    @dblclick="height = usual"
    @keydown="key"
  >
    <i />
  </div>
</template>

<style scoped>
.handle {
  position: relative;
  z-index: 3;
  height: 13px;
  display: grid;
  place-items: center;
  cursor: ns-resize;
  touch-action: none;
}
.handle::before {
  position: absolute;
  right: 0;
  left: 0;
  height: 1px;
  background: var(--line);
  content: '';
  transition: background-color var(--t-fast) var(--ease-out);
}
/* The mouse finds it more easily than the eye. */
.handle::after {
  position: absolute;
  inset: -4px 0;
  content: '';
}
i {
  position: relative;
  width: 36px;
  height: 3px;
  border-radius: 3px;
  background: var(--line-2);
  transition:
    width var(--t-base) var(--ease-out),
    height var(--t-base) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}
.handle:is(:hover, :focus-visible, .dragging)::before {
  background: var(--line-2);
}
.handle:is(:hover, :focus-visible, .dragging) i {
  width: 72px;
  height: 7px;
  background: var(--text);
}
.handle:focus-visible {
  outline: none;
}
</style>
