<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import UiButton from './Button.vue'

/** A square button with only a picture on it. `label` is what it does, for the reader and the tip. */
withDefaults(
  defineProps<{
    label: string
    /** Set it only for a button that stays on: it then reads as pressed or not. */
    pressed?: boolean
    variant?: 'ghost' | 'primary' | 'secondary' | 'danger'
    size?: 'md' | 'lg' | 'sm'
    disabled?: boolean
    loading?: boolean
    to?: RouteLocationRaw
    href?: string
  }>(),
  { pressed: undefined, variant: 'ghost', size: 'md', disabled: false, loading: false },
)
const SIZE = { md: 'icon', lg: 'icon-lg', sm: 'icon-sm' } as const
</script>

<template>
  <UiButton
    class="ui-icon-button"
    :class="{ 'is-pressed': pressed }"
    :variant="variant"
    :size="SIZE[size]"
    :disabled="disabled"
    :loading="loading"
    :to="to"
    :href="href"
    :aria-label="label"
    :aria-pressed="pressed"
    :title="label"
    ><template v-if="!loading"><slot /></template
  ></UiButton>
</template>

<style scoped>
.ui-icon-button.ui-button--ghost {
  color: var(--text);
}
.ui-icon-button.is-pressed {
  background: var(--surface-2);
  box-shadow: inset 0 -2px 0 var(--fill);
}
</style>
