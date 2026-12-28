<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { shallowRef, watch } from 'vue'

/**
 * Settings that float over the page. The film keeps its size and stays in sight, so every change is
 * seen at once: beside the film where there is room, and from below on a phone.
 */
const props = defineProps<{ title: string; phone?: boolean }>()
const open = defineModel<boolean>('open', { required: true })
/** Of a page in full screen only what lies inside the player can be seen. */
const home = shallowRef<HTMLElement | 'body'>('body')
watch(
  open,
  value => {
    if (value) home.value = (document.fullscreenElement as HTMLElement | null) ?? 'body'
  },
  { immediate: true },
)
/** Beside the film a press on it plays or stops it; the settings stay. */
const keep = (event: Event) => {
  if (!props.phone) event.preventDefault()
}
</script>

<template>
  <DialogRoot v-model:open="open" :modal="false">
    <DialogPortal :to="home">
      <div v-if="phone && open" class="look-dialog__scrim" />
      <DialogContent
        class="surface-dark look-dialog"
        :class="{ phone }"
        :aria-describedby="undefined"
        @interact-outside="keep"
        @keydown.stop
        @keydown.esc="open = false"
      >
        <header>
          <DialogTitle>{{ title }}</DialogTitle>
          <DialogClose aria-label="關閉"><X :size="20" /></DialogClose>
        </header>
        <div class="look-dialog__body"><slot /></div>
        <footer v-if="$slots.footer"><slot name="footer" /></footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.look-dialog__scrim {
  position: fixed;
  z-index: var(--z-scrim);
  inset: 0;
  background: transparent;
}
.look-dialog {
  position: fixed;
  z-index: var(--z-popover);
  right: var(--s4);
  bottom: var(--s4);
  width: min(380px, calc(100vw - 2 * var(--s4)));
  height: min(600px, calc(100dvh - 2 * var(--s4)));
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  overflow: hidden;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  outline: 0;
  background: var(--float);
  box-shadow: var(--lift-2);
  color: var(--text);
}
.look-dialog.phone {
  right: 0;
  bottom: 0;
  left: 0;
  width: auto;
  /* The film above it stays in sight. */
  height: min(58dvh, 520px);
  border-width: 1px 0 0;
  border-radius: 16px 16px 0 0;
}
.look-dialog > header {
  min-height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--s1) 0 var(--s4);
}
.look-dialog h2 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.look-dialog > header button {
  width: var(--tap-lg);
  height: var(--tap-lg);
  display: grid;
  place-items: center;
  border: 0;
  border-radius: var(--r2);
  background: none;
  color: var(--text-2);
  cursor: pointer;
}
.look-dialog > header button:hover {
  color: var(--text);
}
.look-dialog__body {
  min-height: 0;
  padding: 0 var(--s4) var(--s4);
  /* The finger moves this list and nothing behind it. */
  overflow: hidden auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
}
.look-dialog > footer {
  display: flex;
  gap: var(--s2);
  padding: var(--s2) var(--s3) calc(var(--s2) + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
}
.look-dialog[data-state='open'] {
  animation: look-dialog-in var(--t-base) var(--ease-out);
}
.look-dialog[data-state='closed'] {
  animation: look-dialog-in var(--t-fast) var(--ease-in) reverse forwards;
}
@keyframes look-dialog-in {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .look-dialog[data-state] {
    animation: none;
  }
}
</style>
