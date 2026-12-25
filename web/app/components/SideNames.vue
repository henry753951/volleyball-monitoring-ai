<script setup lang="ts">
/** Which team stands on which side of the picture, in the colour that it has everywhere. */
defineProps<{
  left: { side: 'home' | 'away'; name: string }
  right: { side: 'home' | 'away'; name: string }
}>()
</script>

<template>
  <div class="sides">
    <span :class="left.side">{{ left.name }}</span
    ><span :class="right.side">{{ right.name }}</span>
  </div>
</template>

<style scoped>
.sides {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  pointer-events: none;
}
.sides span {
  max-width: 40%;
  overflow: hidden;
  padding: 0.2em 0.6em;
  background: var(--home);
  color: var(--home-ink, #fff);
  font-size: var(--sides, 14px);
  font-weight: 700;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sides .away {
  background: var(--away);
  color: var(--away-ink, #fff);
}
</style>
