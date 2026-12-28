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
import { useMutationObserver } from '@vueuse/core'
import { computed, ref, useAttrs, useTemplateRef } from 'vue'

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
const shown = computed(() => props.options.find(option => option.value === model.value)?.label)
/* One mark glides to the option under the pointer or the keys, instead of a jump from row to row. */
const list = useTemplateRef<HTMLElement>('list')
const mark = ref<{ top: number; height: number } | null>(null)
useMutationObserver(
  list,
  () => {
    const row = list.value?.querySelector<HTMLElement>('[data-highlighted]')
    if (row) mark.value = { top: row.offsetTop, height: row.offsetHeight }
  },
  { subtree: true, attributes: true, attributeFilter: ['data-highlighted'] },
)
const attrs = useAttrs()
const ariaLabel = computed(() =>
  typeof attrs['aria-label'] === 'string' ? attrs['aria-label'] : undefined,
)
</script>

<template>
  <SelectRoot v-model="model">
    <SelectTrigger class="ui-select__trigger" :aria-label="ariaLabel">
      <SelectValue :placeholder="props.placeholder">
        <span class="ui-select__value">
          <Transition name="ui-select-value">
            <span :key="model">{{ shown ?? props.placeholder }}</span>
          </Transition>
        </span>
      </SelectValue>
      <ChevronDown class="ui-select__arrow" :size="14" aria-hidden="true" />
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        class="surface-dark ui-select__content"
        position="popper"
        align="start"
        :align-offset="-6"
        :side-offset="6"
        :collision-padding="12"
      >
        <SelectViewport class="ui-select__viewport">
          <div ref="list" class="ui-select__list">
            <span
              v-if="mark"
              class="ui-select__mark"
              :style="{ height: `${mark.height}px`, transform: `translateY(${mark.top}px)` }"
              aria-hidden="true"
            />
            <SelectItem
              v-for="(option, index) in props.options"
              :key="option.value"
              class="ui-select__item"
              :style="{ '--i': Math.min(index, 8) }"
              :value="option.value"
              :disabled="option.disabled"
            >
              <SelectItemText>{{ option.label }}</SelectItemText>
              <SelectItemIndicator class="ui-select__indicator"
                ><Check :size="14" :stroke-width="2.6"
              /></SelectItemIndicator>
            </SelectItem>
          </div>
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
.ui-select__value {
  min-width: 0;
  display: grid;
  overflow: hidden;
}
.ui-select__value > span {
  grid-area: 1 / 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ui-select__arrow {
  flex: none;
  color: var(--text-2);
  transition: transform var(--t-base) var(--ease-out);
}
.ui-select__trigger[data-state='open'] .ui-select__arrow {
  transform: rotate(180deg);
}
/* The new choice rolls in from below, the old one leaves upwards. */
.ui-select-value-enter-active,
.ui-select-value-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.ui-select-value-enter-from {
  opacity: 0;
  transform: translateY(70%);
}
.ui-select-value-leave-to {
  opacity: 0;
  transform: translateY(-70%);
}
.ui-select__content {
  /* SelectPortal renders under body; keep it above Dialog/Sheet surfaces. */
  z-index: var(--z-select);
  min-width: max(calc(var(--reka-select-trigger-width) + 12px), 132px);
  max-height: min(340px, calc(100dvh - 32px));
  overflow: hidden;
  border: 1px solid var(--edge);
  border-radius: 12px;
  background: var(--float);
  color: var(--text);
  box-shadow: var(--lift-2);
  transform-origin: var(--reka-select-content-transform-origin);
}
.ui-select__content[data-state='open'] {
  animation: ui-select-open var(--t-base) var(--ease-out);
}
.ui-select__content[data-state='closed'] {
  animation: ui-select-close var(--t-fast) var(--ease-in) forwards;
}
.ui-select__viewport {
  max-height: inherit;
  overflow-y: auto;
  padding: 5px;
}
.ui-select__list {
  position: relative;
}
.ui-select__mark {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  border-radius: 8px;
  background: var(--surface-3);
  transition:
    transform 160ms var(--ease-out),
    height 160ms var(--ease-out);
}
.ui-select__item {
  position: relative;
  min-height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 0 10px;
  border-radius: 8px;
  outline: 0;
  color: var(--text-2);
  font-size: var(--float-text);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  transition: color var(--t-fast) var(--ease-out);
}
.ui-select__content[data-state='open'] .ui-select__item {
  animation: ui-select-row var(--t-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i) * 22ms);
}
.ui-select__item:is([data-highlighted], [data-state='checked']) {
  color: var(--text);
}
.ui-select__item[data-state='checked'] {
  font-weight: var(--weight-strong);
}
.ui-select__item[data-disabled] {
  opacity: 0.45;
  cursor: default;
}
.ui-select__indicator {
  display: grid;
  flex: none;
  place-items: center;
}
@keyframes ui-select-open {
  from {
    opacity: 0;
    transform: scale(0.94) translateY(-6px);
  }
}
@keyframes ui-select-close {
  to {
    opacity: 0;
    transform: scale(0.97) translateY(-4px);
  }
}
@keyframes ui-select-row {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
}
@media (pointer: coarse) {
  .ui-select__item {
    min-height: 44px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-select__content[data-state],
  .ui-select__content[data-state='open'] .ui-select__item {
    animation: none;
  }
  .ui-select__mark,
  .ui-select-value-enter-active,
  .ui-select-value-leave-active {
    transition: none;
  }
}
</style>
