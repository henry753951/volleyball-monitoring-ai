<script setup lang="ts">
import { Check } from 'lucide-vue-next'

defineProps<{
  label: string
  on: boolean
  /** It has just been changed by something else than a press on it. */
  lit?: boolean
  disabled?: boolean
}>()
</script>

<template>
  <button
    type="button"
    role="switch"
    class="look-toggle"
    :class="{ lit }"
    :aria-label="label"
    :aria-checked="on"
    :disabled="disabled"
  >
    <i><Check :size="13" :stroke-width="3.2" aria-hidden="true" /></i><span>{{ label }}</span>
  </button>
</template>

<style scoped>
.look-toggle {
  min-width: 0;
  min-height: 34px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--r2);
  background: none;
  color: var(--text);
  font: inherit;
  font-size: var(--text-sm);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.look-toggle:hover:not(:disabled) {
  background: var(--surface-2);
}
.look-toggle:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
.look-toggle:disabled {
  opacity: 0.4;
  cursor: default;
}
span {
  overflow: hidden;
  text-overflow: ellipsis;
}
i {
  width: 17px;
  height: 17px;
  display: grid;
  flex: none;
  place-items: center;
  border-radius: 5px;
  box-shadow: inset 0 0 0 1.5px var(--text-2);
  color: transparent;
  transition:
    background-color var(--t-fast) ease-out,
    color var(--t-fast) ease-out;
}
[aria-checked='true'] i {
  background: var(--fill);
  box-shadow: none;
  color: var(--on-fill);
}
.lit {
  animation: look-lit 2.2s var(--ease-out);
}
@keyframes look-lit {
  0%,
  40% {
    background: color-mix(in srgb, var(--next) 34%, transparent);
  }
}
@media (pointer: coarse) {
  .look-toggle {
    min-height: 44px;
  }
}
@media (prefers-reduced-motion: reduce) {
  i {
    transition: none;
  }
}
</style>
