<script setup lang="ts">
import { useFullscreen, useIdle, useWakeLock } from '@vueuse/core'
import { Maximize } from 'lucide-vue-next'

definePageMeta({ layout: false })
useHead({ title: '大螢幕 · VollyAI' })

const matchId = String(useRoute().params.matchId)
const state = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { refreshIntervalMs: 15_000 })
useCoachSocket()
const link = useStageLink(matchId, 'stage')
const match = computed(() => state.data.value?.match ?? null)

const root = useTemplateRef<HTMLElement>('root')
const { isFullscreen, toggle } = useFullscreen(root)
const { idle } = useIdle(2_500)
const wakeLock = useWakeLock()
onMounted(() => void wakeLock.request('screen').catch(() => undefined))
</script>

<template>
  <main
    ref="root"
    class="stage-page"
    :class="{ 'stage-page--quiet': idle }"
    @dblclick="toggle"
    @keydown.f="toggle"
  >
    <StageProgram
      v-if="match"
      :match="match"
      :analytics="analytics.data.value"
      :cue="link.cue.value"
      @showing="link.showing.value = $event"
    />
    <p v-else role="status">
      {{ state.error.value ? '讀不到這場比賽，請確認已登入' : '載入比賽中' }}
    </p>
    <button v-if="!isFullscreen && !idle" type="button" @click="toggle">
      <Maximize :size="20" />全螢幕
    </button>
  </main>
</template>

<style scoped>
.stage-page {
  position: fixed;
  inset: 0;
  background: var(--ink);
  color: var(--chalk);
}
.stage-page--quiet {
  cursor: none;
}
.stage-page p {
  height: 100%;
  display: grid;
  place-items: center;
  margin: 0;
  font-size: 1.5rem;
}
.stage-page button {
  position: absolute;
  right: 24px;
  bottom: 24px;
  min-height: 48px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 0 20px;
  border: 0;
  border-radius: 4px;
  background: var(--chalk);
  color: var(--ink);
  font-size: 1rem;
  font-weight: 700;
}
</style>
