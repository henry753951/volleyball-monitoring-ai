<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const again = ref(false)
const missing = computed(() => props.error.statusCode === 404)
const title = computed(() => (missing.value ? '找不到這個頁面' : '頁面打不開'))
const line = computed(() =>
  missing.value
    ? '網址可能打錯了，或場次已經刪除。'
    : again.value
      ? '正在自動重新載入。'
      : '重新載入通常就會好。',
)
useHead({ title: () => `${title.value} · VollyAI` })

/* Right after an update a page may still ask for a file of the old version. Loading it again helps,
   so it does that by itself; a page that stays broken is not loaded for ever. */
const KEY = 'vollyai-reloads'
const TRIES = 3
const WITHIN_MS = 30_000
onMounted(() => {
  if (missing.value) return
  try {
    const now = Date.now()
    const last = (JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as number[]).filter(
      at => now - at < WITHIN_MS,
    )
    if (last.length >= TRIES) return
    sessionStorage.setItem(KEY, JSON.stringify([...last, now]))
    again.value = true
    setTimeout(() => window.location.reload(), 1_200 * (last.length + 1))
  } catch {
    // Without storage it is left to the button.
  }
})

const home = () => clearError({ redirect: '/' })
const reload = () => window.location.reload()
</script>

<template>
  <main class="error-page">
    <UiState
      :title="title"
      :line="line"
      :kind="missing ? 'empty' : 'error'"
      :error="error"
      retry-label="重新載入"
      @retry="reload"
    >
      <UiButton :variant="missing ? 'primary' : 'secondary'" @click="home">回場次列表</UiButton>
    </UiState>
  </main>
</template>

<style scoped>
.error-page {
  height: 100dvh;
  background: var(--bg);
  color: var(--text);
}
</style>
