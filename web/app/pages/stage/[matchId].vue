<script setup lang="ts">
import { useFullscreen, useIdle, useIntervalFn, useWakeLock } from '@vueuse/core'
import { Maximize } from 'lucide-vue-next'
import { STAGE_JUMP, type StageCue, type StageScene } from '~/lib/stage/stageLink'
import type StageProgram from '~/components/stage/StageProgram.vue'
import { createCatchUp } from '~/utils/stage/stageCatchUp'
import { withShownScore } from '~/utils/stage/shownScore'
import { STAGE_LEVEL } from '~/utils/stage/stageLevel'

definePageMeta({ layout: false })
useHead({ title: '大螢幕 · VollyAI' })

const matchId = String(useRoute().params.matchId)
const state = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { refreshIntervalMs: 15_000, profile: 'summary' })
useCoachSocket()
const link = useStageLink(matchId, 'stage')
/** Known data can be here before the page from the server is taken over, which must look the same. */
const ready = ref(!useNuxtApp().isHydrating)
onMounted(() => (ready.value = true))
const match = computed(() => (ready.value ? (state.data.value?.match ?? null) : null))
const catchUp = createCatchUp(Date.now())
const caughtUp = ref(0)
watch(state.lastUpdatedAt, at => (caughtUp.value = catchUp(at?.getTime() ?? null)), {
  immediate: true,
})

const program = useTemplateRef<InstanceType<typeof StageProgram>>('program')
const { level } = useStageHealth(
  {
    video: () => program.value?.videoOnScreen() ?? null,
    sceneId: () => link.air.value.sceneId,
    clip: () => program.value?.clip() ?? { state: 'none', progress: 0, waiting: false },
    size: () => program.value?.size() ?? { width: 0, height: 0 },
  },
  link.reportHealth,
)
useStageCopy(
  {
    video: () => program.value?.videoOnScreen() ?? null,
    facts: () => program.value?.facts() ?? { rallyId: null, decided: false, live: false },
    busy: () => level.value >= STAGE_LEVEL.calm,
    watched: link.watched,
  },
  link.sendPicture,
)

provide(STAGE_JUMP, link.jump)
link.onControl(value => program.value?.control(value))
/** Often enough for a line that moves; nobody asks for it without a desk. */
const TRANSPORT_MS = 200
useIntervalFn(() => {
  if (program.value && (link.watched() || link.remote.status.value === 'paired'))
    link.reportTransport(program.value.transport())
}, TRANSPORT_MS)

useShirtColors(match)
const cue = computed(() => {
  const value = link.cue.value as StageCue
  return { ...value, colors: kitsOf(matchId, value.colors) }
})
const shownMatch = computed(() => match.value && withShownScore(match.value, cue.value.score))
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
      v-if="shownMatch"
      ref="program"
      :match="shownMatch"
      :analytics="analytics.data.value"
      :cue="cue"
      :prepare="link.prepared.value as StageScene | null"
      :layers="link.layers.value"
      :level="level"
      :catch-up="caughtUp"
      @showing="link.showing.value = $event"
      @scene="link.report"
      @failed="link.reportFailed"
    />
    <!-- The audience may be watching already, so loading shows nothing. -->
    <p v-else-if="state.error.value" role="status">讀不到這場比賽，請確認已登入</p>
    <div
      v-if="match && !isFullscreen"
      class="stage-tools"
      :class="{
        sleeping: idle && !['waiting', 'connecting'].includes(link.remote.status.value),
      }"
      @dblclick.stop
    >
      <DirectorPair host :remote="link.remote" />
      <button type="button" @click="toggle"><Maximize :size="20" />全螢幕</button>
    </div>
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
.stage-tools {
  display: flex;
  gap: 12px;
  align-items: center;
  position: absolute;
  z-index: 1;
  right: 24px;
  bottom: 24px;
}
.stage-tools.sleeping:not(:has(:focus-visible)) {
  opacity: 0;
  pointer-events: none;
}
.stage-tools > button {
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
