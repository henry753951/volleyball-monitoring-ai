<script setup lang="ts">
const { state } = useCoachSocket()
</script>

<template>
  <span class="link" :class="state" role="status">{{
    state === 'online' ? '即時' : state === 'connecting' ? '連線中' : '已離線'
  }}</span>
</template>

<style scoped>
.link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 0 8px;
  color: inherit;
  font-size: 0.86rem;
  font-weight: 600;
  white-space: nowrap;
}
.link::before {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--mist);
  content: '';
}
.link.online::before {
  background: #37c07c;
}
.link.offline::before {
  background: #ff5a62;
}
</style>
