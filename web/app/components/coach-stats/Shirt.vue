<script setup lang="ts">
/** The number of a player on the colour of the team: the same sign for a person everywhere. */
defineProps<{ number: string; side?: 'home' | 'away' | null; large?: boolean }>()
</script>

<template>
  <b class="shirt" :class="[side, { large }]">{{ number }}</b>
</template>

<style scoped>
.shirt {
  min-width: 38px;
  box-sizing: border-box;
  display: inline-block;
  flex: none;
  padding: 0 6px;
  border-radius: var(--r2);
  background: var(--surface-3);
  color: var(--text);
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 34px;
  text-align: center;
}
.shirt.home {
  background: var(--home);
  color: var(--home-ink, #fff);
}
.shirt.away {
  background: var(--away);
  color: var(--away-ink, #fff);
}
.shirt.large {
  min-width: 60px;
  padding: 0 var(--s2);
  font-size: 2.125rem;
  line-height: 56px;
}
</style>
