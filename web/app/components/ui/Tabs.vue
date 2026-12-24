<script setup lang="ts">
import { TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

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
const line = ref<{ left: number; width: number } | null>(null)
/** The line is in place before it may glide, so it does not fly in from the left. */
const settled = ref(false)
let observer: ResizeObserver | null = null

function place(scroll: boolean) {
  const on = root.value?.querySelector<HTMLElement>('.ui-tabs__trigger[data-state="active"]')
  line.value = on && on.offsetWidth ? { left: on.offsetLeft, width: on.offsetWidth } : null
  const box = root.value
  if (!scroll || !on || !box || box.scrollWidth <= box.clientWidth) return
  // Not scrollIntoView: that would also move the page.
  if (on.offsetLeft < box.scrollLeft) box.scrollLeft = on.offsetLeft - 24
  else if (on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth)
    box.scrollLeft = on.offsetLeft + on.offsetWidth - box.clientWidth + 24
}

const lineStyle = computed(() =>
  line.value
    ? { transform: `translateX(${line.value.left}px) scaleX(${line.value.width})` }
    : { opacity: 0 },
)

watch([model, () => props.options, () => props.variant], () => void nextTick(() => place(true)), {
  deep: true,
})
onMounted(() => {
  place(true)
  requestAnimationFrame(() => (settled.value = true))
  if (typeof ResizeObserver === 'undefined' || !root.value) return
  // Fonts and counts arrive later and change the widths.
  observer = new ResizeObserver(() => place(false))
  observer.observe(root.value)
  if (root.value.firstElementChild) observer.observe(root.value.firstElementChild)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div
    ref="root"
    class="ui-tabs"
    :class="[`ui-tabs--${variant}`, { 'ui-tabs--fill': fill, 'is-settled': settled }]"
  >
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
        <span v-if="variant === 'line'" class="ui-tabs__line" :style="lineStyle" />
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
      <span v-if="variant === 'line'" class="ui-tabs__line" :style="lineStyle" />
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
.ui-tabs__line {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 1px;
  height: 3px;
  background: var(--fill);
  pointer-events: none;
  transform-origin: 0 50%;
}
.is-settled .ui-tabs__line {
  transition: transform var(--t-base) var(--ease-move);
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
