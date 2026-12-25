<script setup lang="ts">
import { X } from 'lucide-vue-next'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui'

withDefaults(
  defineProps<{
    open?: boolean
    title: string
    description?: string
    side?: 'left' | 'right'
  }>(),
  {
    open: false,
    description: '',
    side: 'right',
  },
)

const emit = defineEmits<{ 'update:open': [open: boolean] }>()
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogTrigger v-if="$slots.trigger" as-child><slot name="trigger" /></DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="ui-sheet__overlay" />
      <DialogContent class="surface-light ui-sheet" :class="`ui-sheet--${side}`">
        <header class="ui-sheet__header">
          <div>
            <DialogTitle class="ui-sheet__title">{{ title }}</DialogTitle>
            <DialogDescription v-if="description" class="ui-sheet__description">{{
              description
            }}</DialogDescription>
          </div>
          <DialogClose class="ui-sheet__close" aria-label="關閉面板"><X :size="19" /></DialogClose>
        </header>
        <UiScrollArea class="ui-sheet__scroll"
          ><div class="ui-sheet__body"><slot /></div
        ></UiScrollArea>
        <footer v-if="$slots.footer" class="ui-sheet__footer"><slot name="footer" /></footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.ui-sheet__overlay {
  position: fixed;
  z-index: var(--z-scrim);
  inset: 0;
  background: var(--scrim);
}
.ui-sheet__overlay[data-state='open'] {
  animation: ui-sheet-fade-in var(--t-base) ease-out both;
}
.ui-sheet__overlay[data-state='closed'] {
  animation: ui-sheet-fade-out var(--t-fast) ease-in both;
}
.ui-sheet {
  position: fixed;
  z-index: var(--z-dialog);
  top: 0;
  bottom: 0;
  width: min(390px, 88vw);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  overflow: hidden;
  background: var(--bg);
  color: var(--text);
  box-shadow: var(--lift-3);
  outline: 0;
}
.ui-sheet--right {
  right: 0;
  border-radius: var(--r3) 0 0 var(--r3);
}
.ui-sheet--left {
  left: 0;
  border-radius: 0 var(--r3) var(--r3) 0;
}
.ui-sheet--right[data-state='open'] {
  animation: ui-sheet-in-right var(--t-slow) var(--ease-out) both;
}
.ui-sheet--right[data-state='closed'] {
  animation: ui-sheet-out-right var(--t-base) var(--ease-in) both;
}
.ui-sheet--left[data-state='open'] {
  animation: ui-sheet-in-left var(--t-slow) var(--ease-out) both;
}
.ui-sheet--left[data-state='closed'] {
  animation: ui-sheet-out-left var(--t-base) var(--ease-in) both;
}
.ui-sheet__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: var(--dialog-head);
  padding: calc(8px + env(safe-area-inset-top)) 8px 8px 18px;
  border-bottom: 1px solid var(--line);
}
.ui-sheet__header > div {
  min-width: 0;
  display: grid;
  gap: 4px;
}
.ui-sheet__title {
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.ui-sheet__description {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
  line-height: 1.45;
}
.ui-sheet__close {
  width: var(--tap);
  height: var(--tap);
  display: grid;
  flex: none;
  place-items: center;
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: var(--text);
  cursor: pointer;
}
.ui-sheet__close:active {
  background: var(--surface-2);
}
.ui-sheet__scroll {
  height: 100%;
  min-height: 0;
}
.ui-sheet__body {
  display: grid;
  gap: 18px;
  padding: 18px 18px calc(28px + env(safe-area-inset-bottom));
}
.ui-sheet__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px calc(12px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
}
@keyframes ui-sheet-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes ui-sheet-fade-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}
@keyframes ui-sheet-in-right {
  from {
    transform: translate3d(100%, 0, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}
@keyframes ui-sheet-out-right {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(100%, 0, 0);
  }
}
@keyframes ui-sheet-in-left {
  from {
    transform: translate3d(-100%, 0, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}
@keyframes ui-sheet-out-left {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(-100%, 0, 0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-sheet__overlay[data-state='open'],
  .ui-sheet[data-state='open'] {
    animation: ui-sheet-fade-in 160ms ease-out both;
  }
  .ui-sheet__overlay[data-state='closed'],
  .ui-sheet[data-state='closed'] {
    animation: ui-sheet-fade-out 120ms ease-in both;
  }
}
</style>
