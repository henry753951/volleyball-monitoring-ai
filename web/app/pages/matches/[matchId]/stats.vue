<script setup lang="ts">
import { knownHitsLine } from '~/utils/playerBoard'
import { averageKmh, fastest, fromOwnSide, type Flight } from '~/utils/flights'
import { isEarned } from '~/utils/pointPlay'
import { rallyStories, type PointKind, type StoryFilter } from '~/utils/rallyStory'
import { stageLeaders } from '~/utils/stageHighlights'
import {
  leadingSide,
  liveCaptureId,
  rowShare,
  stageScore,
  stageSets,
  stageTeamRows,
} from '~/utils/stagePresentation'

const route = useRoute()
const report = computed({
  get: () => (route.query.report === 'summary' ? 'summary' : 'scouting'),
  set: (value: string) => {
    void navigateTo(
      { path: route.path, query: { ...route.query, report: value } },
      { replace: true },
    )
  },
})
const reports = [
  { value: 'scouting', label: '接發進攻' },
  { value: 'summary', label: '全場比較' },
]
const matchId = computed(() => String(route.params.matchId))
const analyticsState = useCoachAnalytics(matchId, { profile: 'summary' })
const analytics = computed(() => analyticsState.data.value)
const coach = useCoachMatchState(matchId)
const match = computed(() => coach.data.value?.match ?? null)
const ready = computed(() => Boolean(match.value && analytics.value))
const error = computed(() => analyticsState.error.value ?? coach.error.value)
const pending = computed(() => analyticsState.pending.value || coach.pending.value)
function retry() {
  void analyticsState.refresh()
  void coach.refresh()
}
const score = computed(() => (match.value ? stageScore(match.value, null) : null))
const inPlay = computed(() => match.value !== null && liveCaptureId(match.value) !== null)
const sets = computed(() =>
  match.value ? stageSets(match.value).filter(set => set.home + set.away > 0) : [],
)
const rows = computed(() =>
  match.value && analytics.value ? stageTeamRows(match.value, analytics.value) : [],
)
const SIDES = ['home', 'away'] as const
/** Where the points of each team came from. */
const SOURCES: { kinds: PointKind[]; label: string; show?: StoryFilter; tone: string }[] = [
  { kinds: ['spike'], label: '殺球得分', show: 'spike', tone: '100%' },
  { kinds: ['block'], label: '攔網得分', show: 'block', tone: '86%' },
  { kinds: ['ace'], label: '發球得分', show: 'ace', tone: '72%' },
  { kinds: ['serve_error', 'spike_error'], label: '對方失誤', show: 'error', tone: '48%' },
  { kinds: ['point'], label: '其他', tone: '26%' },
]
const sources = computed(() => {
  if (!match.value || !analytics.value) return null
  const stories = rallyStories(match.value, analytics.value)
  return SIDES.map(side => {
    const own = stories.filter(story => story.side === side)
    return {
      side,
      name: match.value!.teams[side === 'home' ? 0 : 1]?.name ?? '',
      total: own.length,
      earned: own.filter(story => isEarned(story.kind)).length,
      parts: SOURCES.map(source => ({
        ...source,
        count: own.filter(story => source.kinds.includes(story.kind)).length,
      })),
    }
  }).filter(item => item.total)
})
const { flights } = useBallFlights(matchId, analytics)
const homeId = computed(() => match.value?.teams[0]?.id ?? '')
const speeds = computed(() =>
  SIDES.map(side => {
    const team = match.value?.teams[side === 'home' ? 0 : 1]
    const own = flights.value.filter(flight => flight.hit.team_id === team?.id)
    const of = (kind: 'serve' | 'spike') => {
      const top = fastest(own, kind, 1)[0]
      return {
        top,
        average: averageKmh(own.filter(flight => flight.kind === kind)),
        count: own.filter(flight => flight.kind === kind && flight.kmh).length,
      }
    }
    return { side, name: team?.name ?? '', serve: of('serve'), spike: of('spike') }
  }),
)
const KINDS = [
  { value: 'all', label: '全部' },
  { value: 'serve', label: '發球' },
  { value: 'spike', label: '殺球' },
  { value: 'won', label: '得分球' },
]
const ballKind = ref('all')
const ballSide = ref('both')
const ballSides = computed(() => [
  { value: 'both', label: '兩隊' },
  { value: 'home', label: match.value?.teams[0]?.name ?? '' },
  { value: 'away', label: match.value?.teams[1]?.name ?? '' },
])
const shownBalls = computed(() =>
  flights.value
    .filter(
      flight =>
        (ballKind.value === 'all' ||
          (ballKind.value === 'won' ? flight.won : flight.kind === ballKind.value)) &&
        (ballSide.value === 'both' ||
          (flight.hit.team_id === homeId.value) === (ballSide.value === 'home')),
    )
    .map(flight => fromOwnSide(flight, homeId.value)),
)
const ballColor = (flight: Flight) =>
  flight.hit.team_id === homeId.value ? matchKits.value.home : matchKits.value.away
const pickedBall = ref<string | null>(null)
const picked = computed(() => flights.value.find(flight => flight.id === pickedBall.value) ?? null)
const watchBall = (flight: Flight) =>
  navigateTo({ path: `/matches/${matchId.value}/live`, query: { rally: flight.hit.rally_id } })
const chosenSet = ref<number | null>(null)
const openSet = (set: number | null) =>
  set !== null && navigateTo({ path: `/matches/${matchId.value}/live`, query: { set } })
const SHOWN_LEADERS = 6
const leaders = computed(() => {
  if (!match.value || !analytics.value) return null
  const { home, away } = stageLeaders(match.value, analytics.value)
  return { home: home.slice(0, SHOWN_LEADERS), away: away.slice(0, SHOWN_LEADERS) }
})
/** Without a name a hit is in the figures of the team, but not in those of any player. */
const known = computed(() => knownHitsLine(analytics.value?.action_events ?? []))
const hasLeaders = computed(() => Boolean(leaders.value?.home.length || leaders.value?.away.length))

const page = useTemplateRef<HTMLElement>('page')
useKeptScroll(`${matchId.value}:stats`, page)
</script>

<template>
  <section ref="page" class="stats">
    <h1 class="page-heading" tabindex="-1">統計</h1>
    <template v-if="ready">
      <div class="stats__body" :class="{ switching: report === 'summary' }">
        <ScoutAnalysis
          v-if="report === 'scouting' && match && analytics"
          :key="matchId"
          :match="match"
          :analytics="analytics"
        >
          <UiTabs v-model="report" :options="reports" aria-label="統計內容" />
        </ScoutAnalysis>
        <UiTabs v-else v-model="report" :options="reports" aria-label="統計內容" />
      </div>
      <template v-if="report === 'summary'">
        <UiState v-if="!rows.length" title="還沒有統計" line="回合分析完成後會出現在這裡。" />
        <div v-else class="stats__body">
          <div class="stats__top" :class="{ 'has-balls': flights.length }">
            <WatchScoreboard
              class="stats__score"
              v-if="score"
              v-model="chosenSet"
              :score="score"
              :sets="sets"
              :playing="inPlay ? score.setNumber : null"
              @update:model-value="openSet"
            />
            <section v-if="flights.length" class="balls">
              <header>
                <h2>全部球路</h2>
                <UiTabs v-model="ballSide" as="filter" :options="ballSides" aria-label="哪一隊" />
                <UiTabs v-model="ballKind" as="filter" :options="KINDS" aria-label="哪些球" />
              </header>
              <div class="balls__court">
                <FlightsCourt
                  :flights="shownBalls"
                  :color-of="ballColor"
                  :colors="matchKits"
                  :names="{ left: match?.teams[0]?.name ?? '', right: match?.teams[1]?.name ?? '' }"
                  :active="pickedBall"
                  interactive
                  @pick="pickedBall = pickedBall === $event ? null : $event"
                />
                <p v-if="picked" class="balls__picked">
                  第 {{ picked.hit.set_number }} 局 第 {{ picked.hit.rally_ordinal }} 球
                  {{ picked.kind === 'serve' ? '發球' : '殺球'
                  }}<b v-if="picked.kmh">約 {{ picked.kmh }} km/h</b
                  ><UiButton variant="secondary" @click="watchBall(picked)">看這一球</UiButton>
                </p>
                <p v-else class="balls__hint">拖曳旋轉 · 滾輪縮放 · 點一條球路</p>
              </div>
              <h2>球速<small>由 3D 球路預測估算</small></h2>
              <div class="fast">
                <div
                  v-for="item in speeds"
                  :key="item.side"
                  :style="{ '--kit': `var(--${item.side})` }"
                >
                  <strong>{{ item.name }}</strong>
                  <button
                    v-for="kind in ['serve', 'spike'] as const"
                    :key="kind"
                    type="button"
                    :disabled="!item[kind].top"
                    @click="item[kind].top && watchBall(item[kind].top!)"
                  >
                    <span>最快{{ kind === 'serve' ? '發球' : '殺球' }}</span
                    ><b>{{ item[kind].top?.kmh ?? '–' }}<em v-if="item[kind].top">km/h</em></b
                    ><small v-if="item[kind].average"
                      >平均 {{ item[kind].average }}，共 {{ item[kind].count }} 球</small
                    >
                  </button>
                </div>
              </div>
            </section>
            <section v-if="sources?.length" class="sources" aria-label="得分怎麼來的">
              <h2>得分怎麼來的</h2>
              <div
                v-for="item in sources"
                :key="item.side"
                :style="{ '--kit': `var(--${item.side})` }"
              >
                <p>
                  <strong>{{ item.name }}</strong
                  ><span>{{ item.total }} 分裡，{{ item.earned }} 分是自己打下來的</span>
                </p>
                <div class="sources__bar">
                  <component
                    :is="part.show ? 'a' : 'span'"
                    v-for="part in item.parts.filter(entry => entry.count)"
                    :key="part.label"
                    :href="part.show ? `/matches/${matchId}/live?show=${part.show}` : undefined"
                    :style="{ flexGrow: part.count, '--tone': part.tone }"
                    @click.prevent="
                      part.show &&
                      navigateTo({ path: `/matches/${matchId}/live`, query: { show: part.show } })
                    "
                    ><i /><b>{{ part.count }}</b
                    ><small>{{ part.label }}</small></component
                  >
                </div>
              </div>
            </section>
          </div>
          <ul class="compare" aria-label="兩隊比較">
            <li v-for="(row, index) in rows" :key="row.label">
              <em>{{ row.label }}</em>
              <div
                v-for="side in SIDES"
                :key="side"
                :class="[side, { ahead: (leadingSide(row) ?? side) === side }]"
              >
                <b
                  >{{ row[side] }}<small v-if="row.unit">{{ row.unit }}</small></b
                ><span
                  ><i
                    :style="{
                      transform: `scaleX(${rowShare(row, side)})`,
                      animationDelay: `${index * 40}ms`,
                    }"
                /></span>
              </div>
            </li>
          </ul>

          <template v-if="hasLeaders">
            <h2>球員得分</h2>
            <p v-if="known" class="stats__known">{{ known }}，其他的沒有算進來。</p>
            <div class="leaders">
              <ol v-for="side in SIDES" :key="side">
                <li v-for="player in leaders?.[side] ?? []" :key="player.id">
                  <UiRow
                    :number="player.jersey"
                    :title="player.name"
                    :sub="`殺球 ${player.spikes} · 攔網 ${player.blocks} · 發球 ${player.aces}`"
                    :figure="player.points"
                    :edge="`var(--${side})`"
                    :to="{ path: `/matches/${matchId}/players`, query: { player: player.id } }"
                  />
                </li>
                <li v-if="!leaders?.[side].length" class="none">還沒有得分</li>
              </ol>
            </div>
          </template>
        </div>
      </template>
    </template>
    <UiState
      v-else-if="error"
      kind="error"
      title="統計讀不到"
      :line="error.message"
      :error="error"
      :retrying="pending"
      @retry="retry"
    />
    <template v-else-if="pending">
      <div class="stats__body"><UiSkeleton :count="6" row="62px" /></div>
    </template>
    <UiState v-else title="找不到這場比賽" />
  </section>
</template>

<style scoped>
.stats {
  height: 100%;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.stats__body {
  max-width: 1080px;
  margin: 0 auto;
  padding: var(--s3) var(--s5) var(--s6);
}
.switching {
  padding-bottom: 0;
}
.compare,
.leaders ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.compare .home {
  --kit: var(--home);
  flex-direction: row-reverse;
}
.compare .away {
  --kit: var(--away);
}
.compare li {
  position: relative;
  height: 62px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 170px;
  border-bottom: 1px solid var(--line);
}
.compare div {
  display: flex;
  align-items: center;
  gap: 20px;
  color: var(--text-2);
}
.compare .ahead {
  color: var(--text);
}
.compare b {
  width: 104px;
  flex: none;
  font-family: var(--figures);
  font-size: var(--text-2xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.compare .home b {
  text-align: right;
}
.compare .ahead b {
  font-weight: var(--weight-figure);
}
.compare small {
  margin-left: 3px;
  font-size: var(--text-sm);
}
.compare span {
  height: 6px;
  flex: 1;
  overflow: hidden;
  border-radius: var(--r1);
  background: var(--surface-2);
}
.compare i {
  width: 100%;
  height: 100%;
  display: block;
  background: var(--kit);
  transform-origin: 0 50%;
}
.compare .home i {
  transform-origin: 100% 50%;
}
.compare em {
  position: absolute;
  inset: 0;
  color: var(--text-2);
  font-size: var(--text-base);
  font-style: normal;
  line-height: 62px;
  text-align: center;
  pointer-events: none;
}
.stats h2 {
  margin: var(--s6) 0 var(--s2);
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.stats__known {
  margin: 0 0 var(--s3);
  color: var(--text-2);
  font-size: var(--text-md);
}
.leaders {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--s6);
}
.leaders li {
  border-top: 1px solid var(--line);
}
.leaders li.none {
  min-height: var(--row);
  display: flex;
  align-items: center;
  color: var(--text-2);
}
.balls {
  min-width: 0;
}
.balls header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
  margin-bottom: var(--s3);
}
.balls header h2 {
  flex: 1;
}
.balls h2 {
  margin: 0;
  font-size: var(--text-lg);
}
.balls h2 small {
  margin-left: var(--s3);
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.balls__court {
  position: relative;
  height: clamp(320px, 52vh, 560px);
  margin-bottom: var(--s5);
  background: var(--court-out);
}
.balls__court p {
  position: absolute;
  right: var(--s4);
  bottom: var(--s3);
  left: var(--s4);
  display: flex;
  align-items: center;
  gap: var(--s3);
  margin: 0;
  font-size: var(--text-md);
}
.balls__court .balls__hint {
  color: var(--text-2);
  font-size: var(--text-sm);
  pointer-events: none;
}
/* The lines run under the words when the court is close. */
.balls__court .balls__hint,
.balls__court .balls__picked {
  right: auto;
  max-width: calc(100% - var(--s4) * 2);
  box-sizing: border-box;
  padding: 4px var(--s2);
  border-radius: var(--r1);
  background: var(--court-out);
}
.fast {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s5);
  margin-top: var(--s3);
}
.fast > div {
  align-content: start;
  column-gap: var(--s3);
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-top: 3px solid var(--kit);
}
.fast strong {
  grid-column: 1 / -1;
  padding: var(--s2) 0;
}
.fast button {
  display: grid;
  justify-items: start;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.fast button:disabled {
  cursor: default;
}
.fast span,
.fast small {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.fast em {
  margin-left: 6px;
  color: var(--text-2);
  font-size: var(--text-md);
  font-style: normal;
  font-weight: var(--weight-strong);
}
.fast b {
  font-family: var(--figures);
  font-size: var(--text-3xl);
  line-height: 1.15;
}
.stats__top {
  display: grid;
  grid-template-columns: minmax(300px, 2fr) 3fr;
  align-items: start;
  gap: var(--s6);
  padding: var(--s4) 0 var(--s5);
}
/* Score and points on the left, the court over both rows on the right. */
.has-balls {
  grid-template-rows: auto 1fr;
}
.has-balls .stats__score,
.has-balls .sources {
  grid-column: 1;
}
.has-balls .balls {
  grid-row: 1 / span 2;
  grid-column: 2;
}
.stats .sources h2 {
  margin: 0 0 var(--s3);
}
.sources > div + div {
  margin-top: var(--s4);
}
.sources p {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0 0 6px;
}
.sources p span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.sources__bar {
  display: flex;
  gap: 2px;
}
.sources__bar > * {
  min-width: 58px;
  display: grid;
  flex-basis: 0;
  color: var(--text);
  text-decoration: none;
}
.sources i {
  height: 8px;
  margin-bottom: 6px;
  background: color-mix(in srgb, var(--kit) var(--tone), var(--surface-2));
}
.sources b {
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
.sources small {
  color: var(--text-2);
  font-size: var(--text-xs);
  white-space: nowrap;
}
@media (hover: hover) {
  .sources a:hover small {
    color: var(--text);
    text-decoration: underline;
  }
}
@media (max-width: 860px) {
  .stats__top {
    grid-template-columns: minmax(0, 1fr);
  }
  .has-balls .balls {
    grid-row: auto;
    grid-column: 1;
  }
}
/* The bars grow once out of the middle of the page. */
@media (prefers-reduced-motion: no-preference) {
  .compare i {
    animation: compare-grow var(--t-slow) var(--ease-out) backwards;
  }
}
@keyframes compare-grow {
  from {
    transform: scaleX(0);
  }
}
@media (max-width: 860px) {
  .leaders {
    grid-template-columns: 1fr;
  }
  .compare li {
    gap: 130px;
  }
  .compare b {
    width: 84px;
  }
}
/* On a phone the name stands above the bars, which would have no room beside it. */
@media (max-width: 620px) {
  .fast {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .stats__body {
    padding-inline: var(--s4);
  }
  .compare li {
    height: 72px;
    align-items: end;
    gap: var(--s4);
    padding-bottom: var(--s2);
  }
  .compare div {
    gap: var(--s2);
  }
  .compare b {
    width: 88px;
  }
  .compare em {
    font-size: var(--text-sm);
    line-height: 32px;
  }
}
</style>
