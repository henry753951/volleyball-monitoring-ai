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
  <TooltipProvider :delay-duration="delay">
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
.ui-tooltip {
  z-index: var(--z-tooltip);
  max-width: 260px;
  padding: 0.45rem 0.62rem;
  border: 1px solid var(--line-2);
  border-radius: var(--float-radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--lift-2);
  font-size: var(--float-text);
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0.01em;
  animation: tooltip-in var(--t-fast) var(--ease-out);
}
.ui-tooltip__arrow {
  fill: var(--surface);
}
@keyframes tooltip-in {
  from {
    opacity: 0;
    transform: translateY(3px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-tooltip {
    animation: none;
  }
}
</style>
