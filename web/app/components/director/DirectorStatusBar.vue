<script setup lang="ts">
import { ChevronUp } from 'lucide-vue-next'
import type { DirectorStatusState } from '~/composables/director/useDirectorStatus'

const props = defineProps<{ status: DirectorStatusState }>()
const open = defineModel<boolean>('open', { required: true })
const { items } = props.status
const { active: saving } = useDataSaver()
</script>

<template>
  <div class="foot">
    <button
      type="button"
      class="status"
      data-own-enter
      :aria-expanded="open"
      aria-label="效能與網路"
      @click="open = !open"
    >
      <span v-for="item in items" :key="item.id" :class="[item.id, { warn: item.warn }]"
        ><small>{{ item.label }}</small
        ><b>{{ item.text }}</b></span
      >
      <span v-if="saving"><b>省流量中</b></span>
      <ChevronUp :size="18" :class="{ open }" aria-hidden="true" />
    </button>
    <slot />
  </div>
</template>

<style scoped>
.foot {
  flex: none;
  display: flex;
  align-items: stretch;
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--line);
}
.status {
  min-width: 0;
  height: var(--tap);
  flex: 1;
  display: flex;
  align-items: center;
  gap: var(--s5);
  overflow: hidden;
  padding: 0 var(--s4) 0 var(--side);
  border: 0;
  background: var(--bg);
  color: var(--text);
  font: inherit;
  font-size: var(--text-xs);
  cursor: pointer;
}
@media (hover: hover) {
  .status:hover {
    background: var(--surface);
  }
}
.status:focus-visible {
  outline-offset: -2px;
}
.status span {
  /* Some fonts draw Chinese above the line; cut text needs that room. */
  margin-top: -4px;
  padding-top: 4px;
  min-width: 0;
  display: flex;
  gap: var(--s2);
  overflow: hidden;
  white-space: nowrap;
}
.status small {
  color: var(--text-2);
  font-size: inherit;
}
.status b {
  margin-top: -4px;
  padding-top: 4px;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight);
  text-overflow: ellipsis;
}
.status .warn b {
  color: var(--warn);
  font-weight: var(--weight-strong);
}
.status svg {
  flex: none;
  margin-left: auto;
  color: var(--text-2);
  transition: transform var(--t-base) var(--ease-out);
}
.status svg.open {
  transform: rotate(180deg);
}
/* A phone has room for three; the panel above shows all of them. */
@media (max-width: 620px) {
  .status .live,
  .status .jobs {
    display: none;
  }
}
</style>
