<script setup lang="ts">
import {
  TooltipArrow,
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from 'reka-ui'

withDefaults(
  defineProps<{ content: string; side?: 'top' | 'right' | 'bottom' | 'left'; delay?: number }>(),
  { side: 'top', delay: 350 },
)
</script>

<template>
  <!-- It only says something: the pointer goes through it to what lies below. -->
  <TooltipProvider :delay-duration="delay" disable-hoverable-content>
    <TooltipRoot>
      <TooltipTrigger as-child><slot /></TooltipTrigger>
      <TooltipPortal
        ><TooltipContent class="surface-dark ui-tooltip" :side="side" :side-offset="7"
          ><slot name="content">{{ content }}</slot
          ><TooltipArrow class="ui-tooltip__arrow" /></TooltipContent
      ></TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>

<style>
[data-reka-popper-content-wrapper]:has(> .ui-tooltip) {
  pointer-events: none;
}
.ui-tooltip {
  z-index: var(--z-tooltip);
  pointer-events: none;
  max-width: 248px;
  padding: 8px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--surface-2) 88%, transparent);
  backdrop-filter: blur(14px) saturate(1.3);
  color: var(--text);
  box-shadow:
    inset 0 0 0 1px var(--line),
    0 10px 28px #00000073;
  font-size: var(--text-sm);
  line-height: 1.5;
  text-wrap: pretty;
  transform-origin: var(--reka-tooltip-content-transform-origin);
  animation: tooltip-in 220ms cubic-bezier(0.16, 1, 0.3, 1);
}
.ui-tooltip__arrow {
  fill: color-mix(in srgb, var(--surface-2) 88%, transparent);
}
@keyframes tooltip-in {
  from {
    opacity: 0;
    transform: scale(0.92);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-tooltip {
    animation: none;
  }
}
</style>
