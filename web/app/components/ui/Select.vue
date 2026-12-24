<script setup lang="ts">
import { Check, ChevronDown } from 'lucide-vue-next'
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    options: readonly SelectOption[]
    placeholder?: string
  }>(),
  { placeholder: '請選擇' },
)

const model = defineModel<string>({ required: true })
const attrs = useAttrs()
const ariaLabel = computed(() =>
  typeof attrs['aria-label'] === 'string' ? attrs['aria-label'] : undefined,
)
</script>

<template>
  <SelectRoot v-model="model">
    <SelectTrigger class="ui-select__trigger" :aria-label="ariaLabel">
      <SelectValue :placeholder="props.placeholder" />
      <ChevronDown :size="14" aria-hidden="true" />
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        class="surface-dark ui-select__content"
        position="popper"
        :side-offset="5"
        :collision-padding="12"
      >
        <SelectViewport class="ui-select__viewport">
          <SelectItem
            v-for="option in props.options"
            :key="option.value"
            class="ui-select__item"
            :value="option.value"
            :disabled="option.disabled"
          >
            <SelectItemIndicator class="ui-select__indicator"
              ><Check :size="13"
            /></SelectItemIndicator>
            <SelectItemText>{{ option.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>

<style>
.ui-select__trigger {
  width: 100%;
  min-width: 0;
  height: var(--control);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px;
  border: 1px solid var(--field-line);
  border-radius: var(--control-radius);
  background: var(--surface);
  color: var(--text);
  font-size: var(--float-text);
  text-align: left;
}
.ui-select__trigger[data-placeholder] {
  color: var(--text-2);
}
.ui-select__trigger:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.ui-select__content {
  /* SelectPortal renders under body; keep it above Dialog/Sheet surfaces. */
  z-index: var(--z-select);
  min-width: var(--reka-select-trigger-width);
  max-height: min(320px, calc(100dvh - 32px));
  overflow: hidden;
  border: 1px solid var(--line-2);
  border-radius: var(--float-radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--lift-2);
}
.ui-select__viewport {
  max-height: inherit;
  overflow-y: auto;
  padding: 5px;
}
.ui-select__item {
  position: relative;
  min-height: var(--control);
  display: flex;
  align-items: center;
  padding: 7px 10px 7px 30px;
  border-radius: 4px;
  outline: 0;
  font-size: var(--float-text);
  cursor: default;
  user-select: none;
}
.ui-select__item[data-highlighted] {
  background: var(--surface-3);
}
.ui-select__item[data-disabled] {
  opacity: 0.45;
}
.ui-select__indicator {
  position: absolute;
  left: 9px;
  display: grid;
  place-items: center;
}
</style>
