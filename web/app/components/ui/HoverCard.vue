<script setup lang="ts">
import {
  HoverCardArrow,
  HoverCardContent,
  HoverCardPortal,
  HoverCardRoot,
  HoverCardTrigger,
} from 'reka-ui'

withDefaults(
  defineProps<{
    side?: 'top' | 'right' | 'bottom' | 'left'
    align?: 'start' | 'center' | 'end'
    sideOffset?: number
    collisionPadding?: number
    openDelay?: number
    closeDelay?: number
    disabled?: boolean
    contentClass?: string
  }>(),
  {
    side: 'left',
    align: 'start',
    sideOffset: 10,
    collisionPadding: 12,
    openDelay: 180,
    closeDelay: 100,
    disabled: false,
    contentClass: '',
  },
)
</script>

<template>
  <HoverCardRoot :open-delay="openDelay" :close-delay="closeDelay">
    <HoverCardTrigger as-child><slot name="trigger" /></HoverCardTrigger>
    <HoverCardPortal v-if="!disabled">
      <HoverCardContent
        :class="['surface-dark', 'ui-hover-card', contentClass]"
        :side="side"
        :align="align"
        :side-offset="sideOffset"
        :collision-padding="collisionPadding"
      >
        <slot />
        <HoverCardArrow class="ui-hover-card__arrow" />
      </HoverCardContent>
    </HoverCardPortal>
  </HoverCardRoot>
</template>

<style>
.ui-hover-card {
  z-index: var(--z-tooltip);
  width: min(250px, calc(100vw - 24px));
  overflow: hidden;
  border: 1px solid var(--line-2);
  border-radius: var(--float-radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--lift-2);
  transform-origin: var(--reka-hover-card-content-transform-origin);
}
.ui-hover-card[data-side='left'] {
  --ui-hover-card-offset: 6px;
}
.ui-hover-card[data-side='right'] {
  --ui-hover-card-offset: -6px;
}
.ui-hover-card[data-state='open'] {
  animation: ui-hover-card-in var(--t-base) var(--ease-out) both;
}
.ui-hover-card[data-state='closed'] {
  animation: ui-hover-card-out var(--t-fast) var(--ease-in) both;
}
.ui-hover-card__arrow {
  fill: var(--surface);
}
@keyframes ui-hover-card-in {
  from {
    opacity: 0;
    transform: translateX(var(--ui-hover-card-offset, 0)) scale(0.97);
  }
  to {
    opacity: 1;
    transform: translateX(0) scale(1);
  }
}
@keyframes ui-hover-card-out {
  from {
    opacity: 1;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(0.98);
  }
}
@media (max-width: 720px) {
  .ui-hover-card {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-hover-card {
    animation: none;
  }
}
</style>
