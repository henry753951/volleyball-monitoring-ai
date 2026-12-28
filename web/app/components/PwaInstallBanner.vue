<script setup lang="ts">
const { $pwa } = useNuxtApp()
const { updating, update } = useAppUpdate()
/** A page that somebody works on is left alone; everywhere else the next step brings the news. */
const BUSY = /^\/(stage|director|annotate)\//
useRouter().afterEach((to, from) => {
  if (!$pwa?.needRefresh || BUSY.test(to.path) || BUSY.test(from.path)) return
  void update()
})
</script>

<template>
  <div v-if="$pwa?.needRefresh" class="surface-dark update" role="status">
    <p>有新版本，比賽空檔再更新。</p>
    <UiButton :loading="updating" @click="update">更新</UiButton>
  </div>
</template>

<style scoped>
.update {
  position: fixed;
  z-index: var(--z-popover);
  right: var(--s4);
  bottom: calc(var(--s4) + env(safe-area-inset-bottom));
  max-width: calc(100vw - 2 * var(--s4));
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s2) var(--s2) var(--s2) var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--r2);
  background: var(--float);
  box-shadow: var(--lift-2);
}
.update p {
  margin: 0;
  font-size: var(--text-md);
}
</style>
