<script setup lang="ts">
import { Play } from 'lucide-vue-next'
import type { CoachRally } from '~/lib/coachDomain'
import { DEFAULT_COLORS } from '~/lib/stageLink'
import { MOMENT_LABELS, stageMoments, stageSheets } from '~/utils/stageHighlights'
import { scoreProgressText } from '~/utils/scoreProgress'
import { liveCaptureId, stageScore, stageSets } from '~/utils/stagePresentation'

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const coach = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { refreshIntervalMs: 15_000, profile: 'summary' })
const match = computed(() => coach.data.value?.match ?? null)

const isLive = ref(false)
const delay = ref<number | null>(null)
const onAir = computed(() => match.value !== null && liveCaptureId(match.value) !== null)
const playing = shallowRef<CoachRally | null>(null)
/** The strip belongs to the match; the score of a replayed rally stands under its picture. */
const score = computed(() => (match.value ? stageScore(match.value, null) : null))
const replayed = computed(() =>
  match.value && playing.value ? stageScore(match.value, playing.value, false) : null,
)
const sets = computed(() =>
  match.value ? stageSets(match.value).filter(set => set.home + set.away > 0) : [],
)
const note = computed(() => (isLive.value ? '直播' : onAir.value ? '連接中' : undefined))

/** The replay goes on where it was when the coach comes back to this page. */
const position = useState(`coach-live-position:${String(route.params.matchId)}`, () => 0)
/** With the data saver no picture plays by itself, except what is on air. */
const saver = useDataSaver()
const layers = useAiLayers()
const wanted = ref(false)
const shows = computed(() => onAir.value || wanted.value || !saver.active.value)
watch(playing, rally => {
  if (rally) wanted.value = true
})

const sheets = computed(() => (match.value ? stageSheets(match.value) : []))
const chosenSet = useMatchChoice('set', value => /^\d+$/.test(value))
/** Without a choice the sheet shows the last set, like the points under the picture. */
const shownSet = computed({
  get: () => {
    if (sheets.value.some(item => String(item.setNumber) === chosenSet.value))
      return chosenSet.value!
    return String(sheets.value.at(-1)?.setNumber ?? 1)
  },
  set: value => (chosenSet.value = value),
})
const setTabs = computed(() =>
  sheets.value.map(item => ({ value: String(item.setNumber), label: `第 ${item.setNumber} 局` })),
)
const sheet = computed(
  () => sheets.value.find(item => String(item.setNumber) === shownSet.value) ?? null,
)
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
const ANNOUNCED_MS = 60_000
let announcedTimer: ReturnType<typeof setTimeout> | undefined
let known: Set<string> | null = null
const present = usePresentAnswer(coach.lastUpdatedAt)
watch(
  [finished, present],
  ([ids, now]) => {
    if (!match.value || !now) return
    const before = known
    known = ids
    if (!before) return
    const fresh = match.value.rallies
      .filter(rally => ids.has(rally.id) && !before.has(rally.id))
      .toSorted(
        (left, right) =>
          left.display_set_number - right.display_set_number ||
          left.display_ordinal - right.display_ordinal,
      )
      .at(-1)
    if (!fresh) return
    announced.value = fresh
    clearTimeout(announcedTimer)
    announcedTimer = setTimeout(() => (announced.value = null), ANNOUNCED_MS)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(announcedTimer))
const RECENT = 6
const recent = computed(() =>
  match.value && analytics.data.value
    ? stageMoments(match.value, analytics.data.value).slice(-RECENT).toReversed()
    : [],
)
const replay = (rallyId: string) => ({
  path: `/matches/${matchId.value}/replay/${rallyId}`,
  query: { from: 'live' },
})
const open = (rallyId: string) => navigateTo(replay(rallyId))
const side = useTemplateRef<HTMLElement>('side')
useKeptScroll(`live:${matchId.value}`, side)
</script>

<template>
  <section class="live-page">
    <h1 class="page-heading" tabindex="-1">現場</h1>
    <template v-if="match">
      <MatchScoreStrip
        v-if="score"
        :score="score"
        :sets="sets"
        :note="note"
        :live="isLive"
        :in-play="onAir"
        :delay-s="isLive ? delay : null"
        :progress="onAir ? scoreProgressText(match) : null"
      />
      <div class="live-page__body">
        <div class="watch">
          <div class="watch__video surface-dark">
            <StageLive
              v-if="shows"
              v-model:position="position"
              :match="match"
              :overlay="{
                match,
                analytics: analytics.data.value,
                layers: layers.layers.value,
                colors: DEFAULT_COLORS,
                level: 0,
              }"
              @live="isLive = $event"
              @delay="delay = $event"
              @rally="playing = $event"
            />
            <button v-else type="button" class="watch__start" @click="wanted = true">
              <Play :size="30" fill="currentColor" /><span>播放比賽回放</span>
            </button>
          </div>
          <div class="watch__under">
            <UiButton v-if="announced" role="status" :to="replay(announced.id)"
              >第 {{ announced.display_ordinal }} 回合分析完成，看回放</UiButton
            >
            <p v-else-if="playing && replayed" class="watch__which">
              回放<b>第 {{ playing.display_set_number }} 局 第 {{ playing.display_ordinal }} 球</b
              ><em>{{ replayed.home.points }}:{{ replayed.away.points }}</em>
            </p>
            <label class="watch__ai"
              >AI 圖層<UiSwitch v-model="layers.on.value" aria-label="AI 圖層"
            /></label>
            <AiExplain />
          </div>
          <UiSkeleton
            v-if="analytics.pending.value"
            class="recent"
            :count="3"
            label="載入最近的得分"
          />
          <template v-else-if="recent.length"
            ><h2 id="recent-points">最近得分</h2>
            <ol class="recent" aria-labelledby="recent-points">
              <li v-for="moment in recent" :key="`${moment.rallyId}${moment.kind}`">
                <UiRow
                  :to="replay(moment.rallyId)"
                  :number="moment.player?.jersey"
                  :title="moment.player?.name ?? match.teams[moment.side === 'home' ? 0 : 1]?.name"
                  :sub="`第 ${moment.setNumber} 局 · ${MOMENT_LABELS[moment.kind]}`"
                  :edge="`var(--${moment.side})`"
                  :chevron="false"
                  ><template #trail
                    ><em>{{ moment.points.home }}:{{ moment.points.away }}</em></template
                  ></UiRow
                >
              </li>
            </ol></template
          >
        </div>
        <aside v-if="sheet" ref="side" aria-label="回合">
          <div class="live-page__sets">
            <UiTabs
              v-model="shownSet"
              as="filter"
              variant="line"
              :options="setTabs"
              aria-label="選擇局"
            />
          </div>
          <Scoresheet
            :points="sheet.points"
            :enabled="finished"
            :state="id => ({ current: id === playing?.id })"
            @pick="open"
          />
        </aside>
        <aside v-else aria-label="回合">
          <UiState title="還沒有回合" line="標好第一個回合後，會出現在這裡。" />
        </aside>
      </div>
    </template>
    <UiState
      v-else-if="coach.error.value"
      kind="error"
      title="場次讀不到"
      :line="coach.error.value.message"
      :error="coach.error.value"
      :retrying="coach.refreshing.value"
      @retry="coach.refresh"
    />
    <template v-else-if="coach.pending.value">
      <div class="surface-dark live-page__strip"><UiSkeleton shape="strip" /></div>
      <div class="live-page__body">
        <div class="watch"><div class="watch__video" /></div>
        <aside><UiSkeleton shape="sheet" :count="30" class="live-page__boxes" /></aside>
      </div>
    </template>
    <UiState v-else title="找不到場次" line="它可能已經刪除。">
      <UiButton to="/">回場次列表</UiButton>
    </UiState>
  </section>
</template>

<style scoped>
.live-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.live-page__strip {
  height: 84px;
  flex: none;
  display: grid;
  align-items: center;
  background: var(--surface);
}
.live-page__boxes {
  padding-top: 60px;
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
  --title-size: 34px;
  position: relative;
  width: 100%;
  min-height: 0;
  /* Score strip, line below, heading and two rows of points. */
  max-height: calc(100dvh - var(--bar) - 84px - 56px - 152px);
  flex: none;
  aspect-ratio: 16 / 9;
  background: var(--ink);
}
.watch__video :deep(.overlay),
.watch__video :deep(video) {
  object-fit: contain;
}
.watch__video :deep(.live p) {
  font-size: var(--text-lg);
}
.watch__video :deep(.live .live__lost) {
  inset: auto 0 20px;
  padding: 10px 20px;
  font-size: var(--text-base);
}
.watch__start {
  position: absolute;
  inset: 0;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s3);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  cursor: pointer;
}
.watch__start:focus-visible {
  outline-offset: -4px;
}
.watch__under {
  height: 56px;
  flex: none;
  display: flex;
  align-items: center;
  padding: 0 var(--s4);
}
.watch__ai {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0 var(--s3) 0 auto;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.watch__under p {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.watch__under b {
  color: var(--text);
  font-weight: var(--weight-strong);
}
.watch em {
  font-family: var(--figures);
  font-size: var(--text-base);
  font-style: normal;
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
}
.watch__under em {
  color: var(--text);
}
.watch h2 {
  flex: none;
  margin: 0;
  padding: 0 var(--s4) var(--s1);
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  line-height: 1.5;
}
.recent {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  align-content: start;
  gap: 0 var(--s4);
  margin: 0;
  padding: 0 var(--s4) var(--s3);
  overflow: hidden auto;
  list-style: none;
}
.recent li {
  border-top: 1px solid var(--line);
}
.live-page aside {
  min-height: 0;
  overflow: hidden auto;
  padding: 0 var(--s4) var(--s4);
  border-left: 1px solid var(--line);
}
.live-page__sets {
  position: sticky;
  z-index: var(--z-sticky);
  top: 0;
  margin: 0 calc(var(--s4) * -1) var(--s3);
  padding: 0 2px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}
@media (max-width: 860px) {
  .live-page__body {
    display: block;
    overflow: hidden auto;
  }
  .recent {
    max-height: 180px;
  }
  .live-page aside {
    overflow: visible;
    border: 0;
  }
}
</style>
