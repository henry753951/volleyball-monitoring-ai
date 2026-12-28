<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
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
/** One mark glides from option to option, instead of a box that is switched on and off. */
const glide = ref<{ x: number; width: number } | null>(null)
const settled = ref(false)
function place() {
  const on = root.value?.querySelector<HTMLElement>('.ui-tabs__trigger[data-state="active"]')
  glide.value = on?.offsetWidth ? { x: on.offsetLeft, width: on.offsetWidth } : null
  // Where it stands first it has always been; only from then on it moves.
  if (glide.value && !settled.value) requestAnimationFrame(() => (settled.value = true))
}
/** In a row that is wider than its place, the chosen one is brought into view. */
function reveal() {
  place()
  const box = root.value
  const on = box?.querySelector<HTMLElement>('.ui-tabs__trigger[data-state="active"]')
  if (!on || !box || box.scrollWidth <= box.clientWidth) return
  // Not scrollIntoView: that would also move the page.
  const bounds = box.getBoundingClientRect()
  const item = on.getBoundingClientRect()
  if (item.left < bounds.left) box.scrollLeft -= bounds.left - item.left + 12
  else if (item.right > bounds.right) box.scrollLeft += item.right - bounds.right + 12
}
watch([model, () => props.options], () => void nextTick(reveal), { deep: true })
onMounted(reveal)
useResizeObserver(root, reveal)
</script>

<template>
  <div ref="root" class="ui-tabs" :class="[`ui-tabs--${variant}`, { 'ui-tabs--fill': fill }]">
    <TabsRoot v-if="as === 'tabs'" v-model="model" class="ui-tabs__root">
      <TabsList class="ui-tabs__list" :aria-label="ariaLabel">
        <TabsTrigger
          v-for="option in options"
          :key="option.value"
          class="ui-tab ui-tabs__trigger"
          :value="option.value"
          :disabled="option.disabled"
        >
          <i v-if="option.dot" aria-hidden="true" :style="{ background: option.dot }" />
          <span>{{ option.label }}</span>
          <small v-if="option.count !== undefined">{{ option.count }}</small>
        </TabsTrigger>
        <span
          v-if="glide"
          class="ui-tabs__glide"
          :class="{ settled }"
          :style="{ width: `${glide.width}px`, transform: `translateX(${glide.x}px)` }"
          aria-hidden="true"
        />
      </TabsList>
    </TabsRoot>
    <div v-else class="ui-tabs__list" role="group" :aria-label="ariaLabel">
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        class="ui-tab ui-tabs__trigger"
        :data-state="model === option.value ? 'active' : 'inactive'"
        :aria-pressed="model === option.value"
        :disabled="option.disabled"
        @click="model = option.value"
      >
        <i v-if="option.dot" aria-hidden="true" :style="{ background: option.dot }" />
        <span>{{ option.label }}</span>
        <small v-if="option.count !== undefined">{{ option.count }}</small>
      </button>
      <span
        v-if="glide"
        class="ui-tabs__glide"
        :class="{ settled }"
        :style="{ width: `${glide.width}px`, transform: `translateX(${glide.x}px)` }"
        aria-hidden="true"
      />
    </div>
  </div>
</template>

<style scoped>
.ui-tabs {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  scrollbar-width: none;
}
.ui-tabs::-webkit-scrollbar {
  display: none;
}
.ui-tabs__list {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 9px;
  box-shadow: inset 0 0 0 1px var(--line);
  vertical-align: middle;
}
.ui-tabs__trigger {
  position: relative;
  z-index: 1;
  flex: none;
  min-width: 34px;
  min-height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: var(--text-sm);
}
/* The bold word takes the room from the start, so nothing shifts when it is chosen. */
.ui-tabs__trigger > span {
  display: grid;
}
.ui-tabs__glide {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 0;
  border-radius: 7px;
  background: color-mix(in srgb, var(--text) 13%, transparent);
  pointer-events: none;
}
.ui-tabs__glide.settled {
  transition:
    transform 280ms cubic-bezier(0.3, 1.25, 0.5, 1),
    width 280ms cubic-bezier(0.3, 1.25, 0.5, 1);
}
/* A finger needs more than a mouse. */
@media (pointer: coarse) {
  .ui-tabs__trigger {
    min-height: 40px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-tabs__glide.settled {
    transition: none;
  }
}
.ui-tabs__trigger i {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
}
.ui-tabs__trigger small {
  min-width: 1ch;
  font-family: var(--figures);
  font-size: var(--text-xs);
  font-weight: var(--weight);
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.ui-tabs--line .ui-tabs__list {
  gap: var(--s1);
  padding: 0;
  border-radius: 0;
  box-shadow: none;
}
.ui-tabs--line .ui-tabs__glide {
  top: auto;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(currentColor, currentColor) center / calc(100% - 18px) no-repeat;
}
.ui-tabs--line .ui-tabs__trigger {
  font-size: var(--text-sm);
  min-height: 40px;
}
.ui-tabs--fill .ui-tabs__list {
  display: flex;
  width: 100%;
  min-width: max-content;
}
.ui-tabs--fill .ui-tabs__trigger {
  flex: 1 0 auto;
  padding-inline: 6px;
}
/* Long rows of labelled counts still fit a phone without shrinking the touch target. */
@media (max-width: 620px) {
  .ui-tabs--line .ui-tabs__list:has(.ui-tabs__trigger:nth-child(4)):has(small) {
    display: flex;
    min-width: max-content;
  }
  .ui-tabs--line .ui-tabs__list:has(.ui-tabs__trigger:nth-child(4)):has(small) .ui-tabs__trigger {
    flex: 1 0 auto;
    flex-direction: column;
    gap: 1px;
    padding-inline: 5px;
    font-size: var(--text-sm);
  }
}
</style>
