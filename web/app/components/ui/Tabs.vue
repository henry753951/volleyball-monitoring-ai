<script setup lang="ts">
import { TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { nextTick, onMounted, ref, watch } from 'vue'

export interface TabsOption {
  value: string
  label: string
  /** Leave it out while the number is not known yet. */
  count?: number | string
  /** A CSS colour for a small mark before the word, e.g. var(--hit-serve). */
  dot?: string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    options: readonly TabsOption[]
    ariaLabel?: string
    /** `segment` for 2-4 modes of one thing, `line` for sections, sets and filters. */
    variant?: 'segment' | 'line'
    /** `tabs` changes what is shown below; `filter` narrows a list (buttons that stay pressed). */
    as?: 'tabs' | 'filter'
    /** Options share the full width. */
    fill?: boolean
  }>(),
  { variant: 'segment', as: 'tabs', fill: false },
)

const model = defineModel<string>({ required: true })

const root = ref<HTMLElement | null>(null)
/** In a row that is wider than its place, the chosen one is brought into view. */
function reveal() {
  const box = root.value
  const on = box?.querySelector<HTMLElement>('.ui-tabs__trigger[data-state="active"]')
  if (!on || !box || box.scrollWidth <= box.clientWidth) return
  // Not scrollIntoView: that would also move the page.
  if (on.offsetLeft < box.scrollLeft) box.scrollLeft = on.offsetLeft - 24
  else if (on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth)
    box.scrollLeft = on.offsetLeft + on.offsetWidth - box.clientWidth + 24
}
watch([model, () => props.options], () => void nextTick(reveal), { deep: true })
onMounted(reveal)
</script>

<template>
  <div ref="root" class="ui-tabs" :class="[`ui-tabs--${variant}`, { 'ui-tabs--fill': fill }]">
    <TabsRoot v-if="as === 'tabs'" v-model="model" class="ui-tabs__root">
      <TabsList class="ui-tabs__list" :aria-label="ariaLabel">
        <TabsTrigger
          v-for="option in options"
          :key="option.value"
          class="ui-tabs__trigger"
          :value="option.value"
          :disabled="option.disabled"
        >
          <i v-if="option.dot" :style="{ background: option.dot }" />
          <span>{{ option.label }}</span>
          <small v-if="option.count !== undefined">{{ option.count }}</small>
        </TabsTrigger>
      </TabsList>
    </TabsRoot>
    <div v-else class="ui-tabs__list" role="group" :aria-label="ariaLabel">
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        class="ui-tabs__trigger"
        :data-state="model === option.value ? 'active' : 'inactive'"
        :aria-pressed="model === option.value"
        :disabled="option.disabled"
        @click="model = option.value"
      >
        <i v-if="option.dot" :style="{ background: option.dot }" />
        <span>{{ option.label }}</span>
        <small v-if="option.count !== undefined">{{ option.count }}</small>
      </button>
    </div>
  </div>
</template>

<style scoped>
.ui-tabs {
  min-width: 0;
}
.ui-tabs__list {
  position: relative;
  display: inline-flex;
  min-width: max-content;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: var(--r2);
  background: var(--surface-2);
}
.ui-tabs__trigger {
  min-height: var(--tap);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 13px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--t-fast) ease,
    color var(--t-fast) ease;
}
.ui-tabs__trigger[data-state='active'] {
  background: var(--chosen);
  color: var(--text);
}
.ui-tabs__trigger:focus-visible {
  outline-offset: -2px;
}
.ui-tabs__trigger:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
@media (hover: hover) {
  .ui-tabs__trigger:hover:not(:disabled) {
    color: var(--text);
  }
}
.ui-tabs__trigger i {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
}
.ui-tabs__trigger small {
  min-width: 1ch;
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.ui-tabs__trigger[data-state='active'] small {
  color: inherit;
}

.ui-tabs--line {
  overflow-x: auto;
  scrollbar-width: none;
}
.ui-tabs--line::-webkit-scrollbar {
  display: none;
}
.ui-tabs--line .ui-tabs__list {
  gap: 0;
  padding: 0;
  border-radius: 0;
  background: transparent;
}
.ui-tabs--line .ui-tabs__trigger {
  min-height: var(--tap-lg);
  padding: 0 14px;
  border-radius: 0;
  font-size: var(--text-base);
}
.ui-tabs--line .ui-tabs__trigger[data-state='active'] {
  background: transparent;
}
/* The line belongs to the word above it, so it always has its place and its width. */
.ui-tabs--line .ui-tabs__trigger {
  position: relative;
}
.ui-tabs--line .ui-tabs__trigger::after {
  position: absolute;
  right: 14px;
  bottom: 0;
  left: 14px;
  height: 2px;
  background: var(--fill);
  content: '';
  transform: scaleX(0);
  transition: transform var(--t-base) var(--ease-out);
}
.ui-tabs--line .ui-tabs__trigger[data-state='active']::after {
  transform: none;
}
.ui-tabs--fill .ui-tabs__list {
  width: 100%;
  min-width: 0;
  display: flex;
}
.ui-tabs--fill .ui-tabs__trigger {
  min-width: 0;
  flex: 1;
  padding-inline: 6px;
}
</style>
