<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { computed } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'

/**
 * One line of a list, 56px: number, title with a second line, figure, arrow.
 * A link with `to`, a button with `button`, otherwise plain. Rows are flat; the list sets the edges.
 */
const props = withDefaults(
  defineProps<{
    title?: string
    sub?: string
    /** Shirt or order number in front. */
    number?: string | number | null
    /** Thin kit colour at the left edge, any CSS colour. */
    edge?: string | null
    figure?: string | number | null
    to?: RouteLocationRaw
    button?: boolean
    active?: boolean
    disabled?: boolean
    /** Arrow at the end; on by default for links. */
    chevron?: boolean
  }>(),
  { button: false, active: false, disabled: false, chevron: undefined },
)
const arrow = computed(() => props.chevron ?? Boolean(props.to))
const classes = computed(() => [
  'ui-row',
  { 'is-active': props.active, 'is-off': props.disabled, 'is-plain': !props.to && !props.button },
])
</script>

<template>
  <component
    :is="to && !disabled ? RouterLink : button || to ? 'button' : 'div'"
    v-bind="
      to && !disabled
        ? { to, 'aria-current': active ? 'true' : undefined }
        : button || to
          ? { type: 'button', disabled, 'aria-pressed': button ? active : undefined }
          : {}
    "
    :class="classes"
    :style="edge ? { '--edge-colour': edge } : undefined"
  >
    <slot name="lead"
      ><b v-if="number !== undefined && number !== null" class="ui-row__number">{{
        number
      }}</b></slot
    >
    <span class="ui-row__copy"
      ><slot
        ><span class="ui-row__title">{{ title }}</span
        ><span v-if="sub || $slots.sub" class="ui-row__sub"
          ><slot name="sub">{{ sub }}</slot></span
        ></slot
      ></span
    >
    <slot name="trail"
      ><b v-if="figure !== undefined && figure !== null" class="ui-row__figure">{{
        figure
      }}</b></slot
    >
    <ChevronRight v-if="arrow" class="ui-row__arrow" :size="18" aria-hidden="true" />
  </component>
</template>

<style scoped>
.ui-row {
  position: relative;
  width: 100%;
  min-height: var(--row);
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 6px var(--s3) 6px var(--s4);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  transition: background-color var(--t-fast) ease-out;
}
.ui-row::before {
  position: absolute;
  top: 8px;
  bottom: 8px;
  left: 0;
  width: 3px;
  background: var(--edge-colour, transparent);
  content: '';
}
.ui-row.is-plain {
  cursor: inherit;
}
.ui-row.is-active {
  background: var(--surface-2);
}
.ui-row.is-off {
  opacity: 0.42;
  cursor: not-allowed;
}
.ui-row:not(.is-plain, .is-off):active {
  background: var(--surface-3);
}
@media (hover: hover) {
  .ui-row:not(.is-plain, .is-off):hover {
    background: var(--hover);
  }
}
.ui-row:focus-visible {
  outline-offset: -2px;
}
.ui-row__number {
  min-width: 2ch;
  flex: none;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  text-align: right;
}
.ui-row__copy {
  min-width: 0;
  display: grid;
  flex: 1;
}
.ui-row__title,
.ui-row__sub {
  overflow: hidden;
  line-height: 1.42;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ui-row__title {
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.ui-row__sub {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.ui-row__figure {
  flex: none;
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
}
.ui-row__arrow {
  flex: none;
  color: var(--text-2);
}
</style>
