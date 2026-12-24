<script setup lang="ts">
/** One thing that can go on air. Green is next, red is on air. */
defineProps<{
  label: string
  detail?: string
  /** Its key on the keyboard. */
  hint?: string
  state: { next: boolean; air: boolean }
  disabled?: boolean
}>()
</script>

<template>
  <button type="button" class="cue" :class="state" :disabled="disabled">
    <slot
      ><strong>{{ label }}</strong
      ><span v-if="detail">{{ detail }}</span
      ><small v-if="hint" aria-hidden="true">{{ hint }}</small></slot
    >
  </button>
</template>

<style scoped>
.cue {
  position: relative;
  min-width: 0;
  min-height: var(--tap);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  overflow: hidden;
  padding: var(--s2) var(--s4);
  border: 0;
  border-radius: var(--r2);
  background: var(--surface);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--t-fast) ease-out,
    transform var(--t-press) ease-out;
}
.cue:active:not(:disabled) {
  transform: scale(0.985);
}
@media (hover: hover) {
  .cue:hover:not(:disabled) {
    background: var(--hover);
  }
}
.cue.next {
  box-shadow: inset 0 0 0 2px var(--next);
}
.cue.air {
  box-shadow: inset 0 0 0 2px var(--onair);
}
.cue:disabled {
  opacity: 0.42;
  cursor: default;
}
.cue:focus-visible {
  outline-offset: -4px;
}
.cue strong,
.cue span {
  /* Some fonts draw Chinese above the line; cut text needs that room. */
  margin-top: -4px;
  padding-top: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cue strong {
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.cue span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.cue small {
  position: absolute;
  top: var(--s2);
  right: var(--s3);
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-xs);
}
@media (any-pointer: coarse) and (not (any-pointer: fine)) {
  .cue small {
    display: none;
  }
}
</style>
