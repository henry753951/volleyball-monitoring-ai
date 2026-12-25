<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const missing = computed(() => props.error.statusCode === 404)
const title = computed(() => (missing.value ? '找不到這個頁面' : '頁面打不開'))
const line = computed(() =>
  missing.value ? '網址可能打錯了，或場次已經刪除。' : '重新載入通常就會好。',
)
useHead({ title: () => `${title.value} · VollyAI` })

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
