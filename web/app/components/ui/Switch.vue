<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

withDefaults(defineProps<{ modelValue?: boolean; disabled?: boolean }>(), {
  modelValue: false,
  disabled: false,
})
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <SwitchRoot
    class="ui-switch"
    :model-value="modelValue"
    :disabled="disabled"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <SwitchThumb class="ui-switch__thumb" />
  </SwitchRoot>
</template>

<style scoped>
.ui-switch {
  position: relative;
  width: var(--switch-w);
  height: var(--switch-h);
  display: flex;
  flex: none;
  align-items: center;
  padding: 2px;
  border: 0;
  border-radius: var(--r-round);
  background: var(--switch-off);
  cursor: pointer;
  transition: background-color var(--t-fast) ease-out;
}
/* The drawing is small, the finger is not. */
.ui-switch::after {
  position: absolute;
  inset: -9px 0;
  content: '';
}
.ui-switch[data-state='checked'] {
  background: var(--switch-on);
}
.ui-switch:disabled {
  cursor: not-allowed;
  opacity: 0.42;
}
.ui-switch__thumb {
  width: calc(var(--switch-h) - 4px);
  height: calc(var(--switch-h) - 4px);
  display: block;
  border-radius: 50%;
  background: #fff;
  transition: transform var(--t-base) var(--ease-out);
}
.ui-switch__thumb[data-state='checked'] {
  background: var(--switch-thumb);
  transform: translateX(calc(var(--switch-w) - var(--switch-h)));
}
</style>
