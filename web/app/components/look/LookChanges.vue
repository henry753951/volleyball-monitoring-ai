<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next'
import type { LookChange } from '~/utils/director/scenarios'

/** For a moment: what the last press put on the picture and what it took away. */
defineProps<{ changes: readonly LookChange[] }>()
</script>

<template>
  <Transition name="changes">
    <ul v-if="changes.length" class="look-changes" role="status">
      <li v-for="change in changes" :key="change.key" :class="{ off: !change.on }">
        <Plus v-if="change.on" :size="12" :stroke-width="3" aria-label="開" /><Minus
          v-else
          :size="12"
          :stroke-width="3"
          aria-label="關"
        />{{ change.label }}
      </li>
    </ul>
  </Transition>
</template>

<style scoped>
.look-changes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  pointer-events: none;
}
li {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px 2px 6px;
  border-radius: var(--r-round);
  background: var(--next);
  color: var(--ink);
  font-size: var(--text-xs);
  font-weight: var(--weight-strong);
  line-height: 1.5;
}
li.off {
  background: #0b0d10d9;
  color: var(--chalk);
}
.changes-enter-active,
.changes-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.changes-enter-from,
.changes-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
@media (prefers-reduced-motion: reduce) {
  .changes-enter-active,
  .changes-leave-active {
    transition: opacity var(--t-fast);
  }
}
</style>
