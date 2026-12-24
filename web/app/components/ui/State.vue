<script setup lang="ts">
import { watch } from 'vue'
import UiButton from './Button.vue'

/**
 * Nothing to show, or it went wrong. One title, at most one more line, and a way on.
 * An error always offers 重試; the raw message goes to the console, never to the page.
 */
const props = withDefaults(
  defineProps<{
    kind?: 'empty' | 'error'
    title: string
    line?: string
    /** What really happened, for the console. */
    error?: unknown
    /** A retry is running. */
    retrying?: boolean
    retryLabel?: string
    /** Only as high as its text, for use inside a panel or list. */
    compact?: boolean
  }>(),
  { kind: 'empty', retrying: false, retryLabel: '重試', compact: false },
)
const emit = defineEmits<{ retry: [] }>()

watch(
  () => props.error,
  error => {
    if (error) console.warn('[state]', props.title, error)
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="ui-state"
    :class="{ 'ui-state--compact': compact }"
    :role="kind === 'error' ? 'alert' : 'status'"
  >
    <slot name="icon" />
    <p class="ui-state__title">{{ title }}</p>
    <p v-if="line" class="ui-state__line">{{ line }}</p>
    <div v-if="kind === 'error' || $slots.default" class="ui-state__actions">
      <UiButton v-if="kind === 'error'" :loading="retrying" @click="emit('retry')">{{
        retryLabel
      }}</UiButton>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.ui-state {
  height: 100%;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: var(--s5);
  color: var(--text);
  text-align: center;
}
.ui-state--compact {
  height: auto;
  min-height: 0;
}
.ui-state__title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  line-height: 1.35;
}
.ui-state__line {
  max-width: 34ch;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
  line-height: var(--leading);
}
.ui-state__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--s2);
  margin-top: var(--s3);
}
</style>
