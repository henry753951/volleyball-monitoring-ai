<script setup lang="ts">
/** A short state: a dot and a word or two. `live` is for on air only. */
withDefaults(
  defineProps<{ tone?: 'neutral' | 'good' | 'bad' | 'warn' | 'live'; label?: string }>(),
  { tone: 'neutral' },
)
</script>

<template>
  <span class="ui-chip" :class="`ui-chip--${tone}`"
    ><i aria-hidden="true" /><slot>{{ label }}</slot></span
  >
</template>

<style scoped>
.ui-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  line-height: 1.3;
  white-space: nowrap;
}
.ui-chip i {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: currentColor;
}
.ui-chip--good i {
  background: var(--good);
}
.ui-chip--warn {
  color: var(--warn);
}
.ui-chip--bad {
  color: var(--bad);
}
.ui-chip--live {
  color: var(--text);
}
.ui-chip--live i {
  background: var(--onair);
}
</style>
