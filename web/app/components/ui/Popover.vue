<script setup lang="ts">
import {
  PopoverAnchor,
  PopoverArrow,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'

withDefaults(
  defineProps<{
    open?: boolean
    side?: 'top' | 'right' | 'bottom' | 'left'
    align?: 'start' | 'center' | 'end'
    sideOffset?: number
    collisionPadding?: number
    sticky?: 'partial' | 'always'
    contentClass?: string
    ariaLabel?: string
    /** Points at this instead of a trigger, and follows it. */
    reference?: { getBoundingClientRect: () => DOMRect }
    /** Leaves the keyboard where it is. */
    quiet?: boolean
  }>(),
  {
    open: false,
    side: 'top',
    align: 'center',
    sideOffset: 9,
    collisionPadding: 12,
    sticky: 'partial',
    contentClass: '',
    ariaLabel: undefined,
    reference: undefined,
    quiet: false,
  },
)

const emit = defineEmits<{
  'update:open': [open: boolean]
  /** Pressed somewhere else; prevent it to stay open. */
  outside: [event: Event]
}>()
</script>

<template>
  <PopoverRoot :open="open" @update:open="emit('update:open', $event)">
    <PopoverAnchor v-if="$slots.anchor" as-child><slot name="anchor" /></PopoverAnchor>
    <PopoverTrigger v-else-if="$slots.trigger" as-child><slot name="trigger" /></PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :class="['surface-dark', 'ui-popover', contentClass]"
        :side="side"
        :align="align"
        :side-offset="sideOffset"
        :collision-padding="collisionPadding"
        :sticky="sticky"
        :aria-label="ariaLabel"
        :reference="reference"
        :update-position-strategy="reference ? 'always' : 'optimized'"
        @pointer-down-outside="emit('outside', $event)"
        @open-auto-focus="quiet && $event.preventDefault()"
        @close-auto-focus="quiet && $event.preventDefault()"
        @focus-outside="quiet && $event.preventDefault()"
      >
        <slot />
        <PopoverArrow class="ui-popover__arrow" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
.ui-popover {
  z-index: var(--z-popover);
  min-width: 180px;
  padding: 7px;
  border: 1px solid var(--edge);
  border-radius: var(--float-radius);
  background: var(--float);
  color: var(--text);
  box-shadow: var(--lift-2);
  outline: 0;
  transform-origin: var(--reka-popover-content-transform-origin);
}
.ui-popover[data-state='open'] {
  animation: ui-popover-in var(--t-base) var(--ease-out) both;
}
.ui-popover[data-state='closed'] {
  animation: ui-popover-out var(--t-fast) var(--ease-in) both;
}
.ui-popover__arrow {
  fill: var(--float);
}
.ui-popover:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}
@keyframes ui-popover-in {
  from {
    opacity: 0;
    transform: scale(0.96) translateY(4px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}
@keyframes ui-popover-out {
  from {
    opacity: 1;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(0.98);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-popover {
    animation: none;
  }
}
</style>
