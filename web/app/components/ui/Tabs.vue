<script setup lang="ts">
import { TabsList, TabsRoot, TabsTrigger } from 'reka-ui'

export interface TabsOption {
  value: string
  label: string
  count?: number
}

defineProps<{
  options: readonly TabsOption[]
  ariaLabel?: string
}>()

const model = defineModel<string>({ required: true })
</script>

<template>
  <TabsRoot v-model="model" class="ui-tabs">
    <TabsList class="ui-tabs__list" :aria-label="ariaLabel">
      <TabsTrigger
        v-for="option in options"
        :key="option.value"
        class="ui-tabs__trigger"
        :value="option.value"
      >
        <span>{{ option.label }}</span>
        <small v-if="option.count !== undefined">{{ option.count }}</small>
      </TabsTrigger>
    </TabsList>
  </TabsRoot>
</template>

<style scoped>
.ui-tabs {
  min-width: 0;
}
.ui-tabs__list {
  display: inline-flex;
  min-width: max-content;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 7px;
  background: var(--shade);
}
.ui-tabs__trigger {
  min-height: 40px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 0 13px;
  border: 0;
  border-radius: 5px;
  outline: 0;
  background: transparent;
  color: var(--slate);
  font-size: 0.92rem;
  font-weight: 600;
  white-space: nowrap;
  transition:
    background-color 140ms ease,
    color 140ms ease,
    box-shadow 140ms ease;
}
.ui-tabs__trigger:hover {
  color: #282e35;
}
.ui-tabs__trigger[data-state='active'] {
  background: #fff;
  color: #11151a;
  box-shadow: 0 1px 3px #1f293719;
}
.ui-tabs__trigger:focus-visible {
  box-shadow: 0 0 0 2px var(--ink);
}
.ui-tabs__trigger small {
  min-width: 16px;
  color: #7c858f;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.ui-tabs__trigger[data-state='active'] small {
  color: var(--slate);
}
@media (prefers-reduced-motion: reduce) {
  .ui-tabs__trigger {
    transition: none;
  }
}
</style>
