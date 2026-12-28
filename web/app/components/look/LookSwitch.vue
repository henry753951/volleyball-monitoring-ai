<script setup lang="ts">
/** One kind of result of the analysis, on or off: the whole line is the switch. */
defineProps<{ label: string; on: boolean; lit?: boolean; disabled?: boolean }>()
</script>

<template>
  <button
    type="button"
    role="switch"
    class="look-switch"
    :class="{ lit }"
    :aria-label="label"
    :aria-checked="on"
    :disabled="disabled"
  >
    <span>{{ label }}</span
    ><i aria-hidden="true" />
  </button>
</template>

<style scoped>
.look-switch {
  min-width: 0;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 8px;
  border: 0;
  border-radius: 7px;
  background: none;
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-sm);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}
.look-switch:hover:not(:disabled) {
  background: var(--surface-2);
}
.look-switch:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
.look-switch:disabled {
  opacity: 0.38;
  cursor: default;
}
[aria-checked='true'] {
  color: var(--text);
}
span {
  overflow: hidden;
  text-overflow: ellipsis;
}
i {
  position: relative;
  width: 28px;
  height: 16px;
  flex: none;
  border-radius: 8px;
  background: var(--switch-off);
  transition: background-color var(--t-fast) var(--ease-out);
}
i::after {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  content: '';
  transition: transform var(--t-base) var(--ease-out);
}
[aria-checked='true'] i {
  background: var(--next);
}
[aria-checked='true'] i::after {
  transform: translateX(12px);
}
.lit {
  animation: switch-lit 2.2s var(--ease-out);
}
@keyframes switch-lit {
  0%,
  40% {
    background: color-mix(in srgb, var(--next) 34%, transparent);
  }
}
</style>
