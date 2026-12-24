<script setup lang="ts">
import { MonitorPlay } from 'lucide-vue-next'
import type { CoachRally } from '~/lib/coachDomain'
import { MOMENT_LABELS, stageMoments, stageSheets } from '~/utils/stageHighlights'
import { liveCaptureId, stageScore, stageSets } from '~/utils/stagePresentation'

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const coach = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { refreshIntervalMs: 15_000 })
const match = computed(() => coach.data.value?.match ?? null)

const isLive = ref(false)
const onAir = computed(() => match.value !== null && liveCaptureId(match.value) !== null)
const playing = shallowRef<CoachRally | null>(null)
const score = computed(() => (match.value ? stageScore(match.value, playing.value, false) : null))
const sets = computed(() =>
  match.value ? stageSets(match.value).filter(set => set.home + set.away > 0) : [],
)
const note = computed(() => (isLive.value ? '直播' : onAir.value ? '連接中' : '回放'))

const sheets = computed(() => (match.value ? stageSheets(match.value) : []))
const chosenSet = ref<number | null>(null)
const shownSet = computed(() => chosenSet.value ?? sheets.value.at(-1)?.setNumber ?? 1)
const sheet = computed(() => sheets.value.find(item => item.setNumber === shownSet.value) ?? null)
const finished = computed(
  () =>
    new Set(
      (match.value?.rallies ?? [])
        .filter(rally => rally.submission.analysis?.status === 'completed')
        .map(rally => rally.id),
    ),
)
/** The newest rally whose analysis came in while the page was open. */
const announced = shallowRef<CoachRally | null>(null)
let known: Set<string> | null = null
watch(finished, ids => {
  if (!match.value) return
  const fresh =
    known && match.value.rallies.find(rally => ids.has(rally.id) && !known!.has(rally.id))
  if (fresh) announced.value = fresh
  known = ids
})
const RECENT = 6
const recent = computed(() =>
  match.value && analytics.data.value
    ? stageMoments(match.value, analytics.data.value)
        .filter(moment => moment.player)
        .slice(-RECENT)
        .toReversed()
    : [],
)
const open = (rallyId: string) => navigateTo(`/matches/${matchId.value}/replay/${rallyId}`)
</script>

<template>
  <section class="live-page">
    <div v-if="coach.pending.value" class="live-page__wait" aria-busy="true" />
    <div v-else-if="!match" class="live-page__state" role="alert">
      <p>{{ coach.error.value ? `場次載入失敗。${coach.error.value.message}` : '找不到場次。' }}</p>
      <button type="button" @click="coach.refresh">重試</button>
    </div>
    <template v-else>
      <MatchScoreStrip v-if="score" :score="score" :sets="sets" :note="note" :live="isLive" />
      <div class="live-page__body">
        <div class="watch">
          <div class="watch__video">
            <StageLive :match="match" @live="isLive = $event" @rally="playing = $event" />
          </div>
          <div class="watch__under">
            <NuxtLink
              v-if="announced"
              class="fresh"
              role="status"
              :to="`/matches/${matchId}/replay/${announced.id}`"
              >第 {{ announced.display_ordinal }} 回合分析完成，看回放</NuxtLink
            >
            <p v-else-if="playing">
              第 {{ playing.display_set_number }} 局第 {{ playing.display_ordinal }} 回合
            </p>
            <NuxtLink class="desk" :to="`/director/${matchId}`"
              ><MonitorPlay :size="19" />導播台</NuxtLink
            >
          </div>
          <ol v-if="recent.length" class="recent" aria-label="最近的得分">
            <li v-for="moment in recent" :key="`${moment.rallyId}${moment.kind}`">
              <NuxtLink :to="`/matches/${matchId}/replay/${moment.rallyId}`" :class="moment.side">
                <b>{{ moment.player?.jersey }}</b>
                <span
                  ><strong>{{ moment.player?.name }}</strong
                  >{{ MOMENT_LABELS[moment.kind] }}</span
                >
                <em>{{ moment.points.home }}:{{ moment.points.away }}</em>
              </NuxtLink>
            </li>
          </ol>
        </div>
        <aside aria-label="回合">
          <div class="live-page__sets">
            <button
              v-for="item in sheets"
              :key="item.setNumber"
              type="button"
              :aria-pressed="item.setNumber === shownSet"
              @click="chosenSet = item.setNumber"
            >
              第 {{ item.setNumber }} 局
            </button>
          </div>
          <Scoresheet
            v-if="sheet"
            :points="sheet.points"
            :enabled="finished"
            :state="id => ({ current: id === playing?.id })"
            @pick="open"
          />
          <p v-else>標好第一個回合後，會出現在這裡。</p>
        </aside>
      </div>
    </template>
  </section>
</template>

<style scoped>
.live-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.live-page__wait {
  flex: 1;
  background: var(--shade);
}
.live-page__state {
  margin: auto;
  text-align: center;
}
.live-page__state button {
  min-height: 44px;
  padding: 0 22px;
  border: 0;
  border-radius: 4px;
  background: var(--ink);
  color: var(--chalk);
  font-weight: 700;
}
.live-page__body {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(260px, 29vw, 380px);
}
.watch {
  min-height: 0;
  display: flex;
  flex-direction: column;
}
/* The whole picture is always visible; what is left of the height belongs to the list below. */
.watch__video {
  --feed-fit: contain;
  position: relative;
  width: 100%;
  min-height: 0;
  max-height: calc(100dvh - 56px - 88px - 60px);
  flex: none;
  aspect-ratio: 16 / 9;
  background: var(--ink);
}
.watch__video :deep(video) {
  object-fit: contain;
}
.watch__video :deep(.live p) {
  font-size: 1.15rem;
}
.watch__video :deep(.live .live__lost) {
  inset: auto 0 20px;
  padding: 10px 20px;
  font-size: 1rem;
}
.watch__under {
  height: 60px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 0 18px;
}
.watch__under p {
  margin: 0;
  color: var(--slate);
  font-size: 0.95rem;
}
.watch__under .fresh {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  color: var(--ink);
  font-weight: 650;
}
.watch__under .desk {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  margin-left: auto;
  padding: 0 18px;
  border-radius: 4px;
  background: var(--ink);
  color: var(--chalk);
  font-weight: 700;
  text-decoration: none;
}
.recent {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  align-content: start;
  gap: 0 20px;
  margin: 0;
  padding: 0 18px 12px;
  overflow: hidden auto;
  list-style: none;
}
.recent a {
  min-height: 56px;
  display: grid;
  grid-template-columns: 46px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  border-top: 1px solid var(--rule);
  color: inherit;
  text-decoration: none;
}
.recent b {
  height: 34px;
  display: grid;
  place-items: center;
  border-left: 3px solid var(--home);
  font-family: var(--figures);
  font-size: 1.2rem;
  font-weight: 680;
}
.recent .away b {
  border-color: var(--away);
}
.recent span {
  min-width: 0;
  color: var(--slate);
  font-size: 0.86rem;
}
.recent strong {
  display: block;
  overflow: hidden;
  color: var(--ink);
  font-size: 0.98rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recent em {
  font-family: var(--figures);
  font-size: 1rem;
  font-style: normal;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
.live-page aside {
  --sheet-cell: #fff;
  --sheet-hover: var(--shade);
  --sheet-note: var(--slate);
  min-height: 0;
  overflow: hidden auto;
  padding: 6px 16px 20px;
  border-left: 1px solid var(--rule);
}
.live-page__sets {
  position: sticky;
  z-index: 1;
  top: -6px;
  display: flex;
  margin: 0 -10px 8px;
  background: var(--paper);
}
.live-page__sets button {
  min-height: 48px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--slate);
  font: inherit;
  font-size: 0.95rem;
  font-weight: 700;
}
.live-page__sets button[aria-pressed='true'] {
  color: var(--ink);
  box-shadow: inset 0 -2px var(--ink);
}
@media (max-width: 760px) {
  .live-page__body {
    display: block;
    overflow: hidden auto;
  }
  .recent {
    max-height: 180px;
  }
  .live-page aside {
    border: 0;
  }
}
</style>
