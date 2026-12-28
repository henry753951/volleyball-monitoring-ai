<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import type { Flight } from '~/utils/flights'
import { hitKindLabel, knownHitsLine } from '~/utils/playerBoard'
import { isEarned } from '~/utils/pointPlay'
import { rallyStories } from '~/utils/rallyStory'
import { hitFilm, rallyEndings, rallyFilm, type FilmBall } from '~/utils/scoutReport'
import {
  lineKey,
  matchOfSet,
  POINT_SOURCES,
  scorerFilm,
  teamFilms,
  teamStrengths,
} from '~/utils/scoutTeams'
import { stageLeaders, type Side } from '~/utils/stageHighlights'
import {
  liveCaptureId,
  stageSets,
  stageTeamRows,
  stageTeams,
  type StageTeamRow,
} from '~/utils/stagePresentation'

const route = useRoute()
const router = useRouter()
/** The comparison, or the first attack after every reception with its records. */
const scouting = computed(() => route.query.report === 'scouting')
function openReport(report: 'scouting' | null) {
  const { report: _report, film: _film, ...query } = route.query
  void router.push({ query: report ? { ...query, report } : query })
}
const matchId = computed(() => String(route.params.matchId))
const analyticsState = useCoachAnalytics(matchId, { profile: 'summary' })
const analytics = computed(() => analyticsState.data.value)
const coach = useCoachMatchState(matchId)
const match = computed(() => coach.data.value?.match ?? null)
const teams = computed(() => (match.value ? stageTeams(match.value) : null))
const names = computed(() => ({
  home: teams.value?.home.name ?? '',
  away: teams.value?.away.name ?? '',
}))
const error = computed(() => analyticsState.error.value ?? coach.error.value)
const pending = computed(() => analyticsState.pending.value || coach.pending.value)
function retry() {
  void analyticsState.refresh()
  void coach.refresh()
}
const SIDES = ['home', 'away'] as const

/* The set is the same choice as on the page of the players. */
const setChoice = useMatchChoice('players-set', value => /^\d+$/.test(value))
const sets = computed(() =>
  match.value ? stageSets(match.value).filter(set => set.home + set.away > 0) : [],
)
const setNumber = computed(() => {
  const chosen = Number(setChoice.value)
  return sets.value.some(set => set.number === chosen) ? chosen : null
})
const setTabs = computed(() => [
  { value: 'all', label: '全場' },
  ...(sets.value.length < 2
    ? []
    : sets.value.map(set => ({ value: String(set.number), label: `第 ${set.number} 局` }))),
])
const setTab = computed({
  get: () => String(setNumber.value ?? 'all'),
  set: value => (setChoice.value = value === 'all' ? null : value),
})
const scope = computed(() =>
  match.value && analytics.value ? matchOfSet(match.value, analytics.value, setNumber.value) : null,
)
/** Sets of the whole match, points of one set. */
const result = computed(() => {
  const one = sets.value.find(set => set.number === setNumber.value)
  return one
    ? { home: one.home, away: one.away }
    : sets.value.length === 1
      ? { home: sets.value[0]!.home, away: sets.value[0]!.away }
      : {
          home: sets.value.filter(set => set.winner === 'home').length,
          away: sets.value.filter(set => set.winner === 'away').length,
        }
})
const inPlay = computed(() => match.value !== null && liveCaptureId(match.value) !== null)

const rows = computed(() =>
  scope.value ? stageTeamRows(scope.value.match, scope.value.analytics) : [],
)
const strengths = computed(() => teamStrengths(rows.value))
const stories = computed(() =>
  match.value && analytics.value ? rallyStories(match.value, analytics.value) : [],
)
const storyById = computed(() => new Map(stories.value.map(story => [story.rallyId, story])))
const flows = computed(() =>
  sets.value
    .filter(set => setNumber.value === null || set.number === setNumber.value)
    .map(set => ({
      ...set,
      stories: stories.value.filter(story => story.setNumber === set.number),
    })),
)

const SHOWN_LEADERS = 6
const leaders = computed(() => {
  if (!scope.value) return null
  const { home, away } = stageLeaders(scope.value.match, scope.value.analytics)
  return { home: home.slice(0, SHOWN_LEADERS), away: away.slice(0, SHOWN_LEADERS) }
})
/** Without a name a hit is in the figures of the team, but not in those of any player. */
const known = computed(() => knownHitsLine(scope.value?.analytics.action_events ?? []))
const hasLeaders = computed(() => Boolean(leaders.value?.home.length || leaders.value?.away.length))
const sources = computed(() =>
  SIDES.map(side => {
    const own = stories.value.filter(
      story =>
        story.side === side && (setNumber.value === null || story.setNumber === setNumber.value),
    )
    return {
      side,
      name: names.value[side],
      total: own.length,
      earned: own.filter(story => isEarned(story.kind)).length,
      parts: POINT_SOURCES.map(source => ({
        key: source.key,
        label: source.label,
        count: own.filter(story => source.kinds.includes(story.kind)).length,
      })),
    }
  }).filter(item => item.total),
)

/* The ways of the balls are only asked for when somebody opens them. */
const more = ref(false)
const { flights } = useBallFlights(matchId, analytics, more)
const shownFlights = computed(() =>
  flights.value.filter(
    flight => setNumber.value === null || flight.hit.set_number === setNumber.value,
  ),
)

/* ---- The balls behind a figure ---- */
const { film, open: openFilm, close: closeFilm } = useScoutFilm()
const films = computed(() =>
  scope.value ? teamFilms(scope.value.match, scope.value.analytics) : null,
)
interface OpenFilm {
  balls: FilmBall[]
  start: string | null
  title: string
  side: Side | null
  number: string | null
  tab: string
}
const opened = computed<OpenFilm | null>(() => {
  const key = film.value
  if (!key || !scope.value || !films.value) return null
  const [kind = '', value = '', rally = null] = key.split(':')
  if (kind === 'player') {
    const player = analytics.value?.players.find(item => item.roster_entry_id === value)
    return {
      balls: scorerFilm(scope.value.match, scope.value.analytics, value),
      start: null,
      title: player?.name ?? '',
      side: player?.team_id === teams.value?.home.id ? 'home' : 'away',
      number: player?.jersey_number ?? null,
      tab: '',
    }
  }
  if (kind === 'set')
    return {
      balls: stories.value
        .filter(story => String(story.setNumber) === value && story.playable)
        .map(rallyFilm),
      start: rally,
      title: `第 ${value} 局`,
      side: null,
      number: null,
      tab: '',
    }
  if (kind === 'ball') {
    const hit = analytics.value?.action_events?.find(
      item => `${value}:${rally}` === shortId(item.id),
    )
    if (!hit) return null
    const player = analytics.value?.players.find(
      item => item.roster_entry_id === hit.roster_entry_id,
    )
    return {
      balls: [
        hitFilm(
          hit,
          hitKindLabel(hit.action_key),
          rallyEndings(match.value, analytics.value),
          player ? { jersey: player.jersey_number, name: player.name } : null,
        ),
      ],
      start: null,
      title: hit.team_id === teams.value?.home.id ? names.value.home : names.value.away,
      side: hit.team_id === teams.value?.home.id ? 'home' : 'away',
      number: null,
      tab: '',
    }
  }
  const side: Side = value === 'away' ? 'away' : 'home'
  return { ...films.value(kind, side), title: names.value[side], side, number: null, tab: kind }
})
/** The ids of the hits begin with a word of their own, which the address does not need. */
const shortId = (id: string) => id.replace(/^ball:/, '')
/** While the layer leaves it still shows what it had. */
const shownFilm = shallowRef(opened.value)
watch(opened, value => value && (shownFilm.value = value))
const filmTabs = computed(() => {
  const shown = shownFilm.value
  if (!shown?.tab || !shown.side || !films.value) return []
  const labels = new Map(
    rows.value.flatMap(row => {
      const key = lineKey(row)
      return key ? [[key, row.label.replace('率', '').replace('（約）', '')] as const] : []
    }),
  )
  for (const source of POINT_SOURCES)
    if (!labels.has(source.key)) labels.set(source.key, source.label)
  return [...labels]
    .map(([value, label]) => ({
      value,
      label: value === 'spike' ? '殺球' : value === 'receive' ? '接球' : label,
      count: films.value!(value, shown.side!).balls.length,
    }))
    .filter(item => item.count || item.value === shown.tab)
})
const filmTab = computed({
  get: () => shownFilm.value?.tab ?? '',
  set: value => openFilm(`${value}:${shownFilm.value?.side ?? 'home'}`),
})
function pickRow(row: StageTeamRow, side: Side) {
  const key = lineKey(row)
  if (key) openFilm(`${key}:${side}`)
}
const pickFlight = (flight: Flight) => openFilm(`ball:${shortId(flight.id)}`)

const page = useTemplateRef<HTMLElement>('page')
useKeptScroll(`${matchId.value}:stats`, page)
</script>

<template>
  <section class="stats">
    <h1 class="page-heading" tabindex="-1">統計</h1>
    <div
      v-if="match && analytics && teams && scouting"
      class="stats__scroll"
      :class="{ under: film }"
    >
      <div class="stats__body">
        <button type="button" class="stats__back" @click="openReport(null)">
          <ChevronLeft :size="22" aria-hidden="true" />兩隊比較
        </button>
        <ScoutAnalysis :key="matchId" :match="match" :analytics="analytics" />
      </div>
    </div>
    <div
      v-else-if="match && analytics && teams"
      ref="page"
      class="stats__scroll"
      :class="{ under: film }"
      :inert="Boolean(film)"
    >
      <div class="stats__body">
        <UiTabs
          v-if="setTabs.length > 1"
          v-model="setTab"
          class="stats__sets"
          :options="setTabs"
          as="filter"
          aria-label="看哪一局"
        />
        <header class="stats__head">
          <div v-for="side in SIDES" :key="side" :class="side">
            <h2>{{ names[side] }}</h2>
            <Transition name="turn" mode="out-in"
              ><b
                :key="result[side]"
                :class="{ behind: result[side] < Math.max(result.home, result.away) }"
                >{{ result[side] }}</b
              ></Transition
            >
            <p>{{ strengths[side].join('，') }}</p>
          </div>
          <span v-if="inPlay">比賽中</span>
        </header>

        <UiState v-if="!rows.length" title="還沒有統計" line="回合分析完成後會出現在這裡。" />
        <template v-else>
          <div class="stats__board">
            <CoachStatsTeamCompare :rows="rows" :names="names" @pick="pickRow" />
            <section class="flows" aria-label="每一局">
              <article v-for="set in flows" :key="set.number">
                <button
                  type="button"
                  :aria-label="`看第 ${set.number} 局的每一球`"
                  @click="openFilm(`set:${set.number}`)"
                >
                  <strong>第 {{ set.number }} 局</strong
                  ><span
                    ><b :class="{ behind: set.home < set.away }">{{ set.home }}</b
                    ><i>:</i><b :class="{ behind: set.away < set.home }">{{ set.away }}</b></span
                  ><ChevronRight :size="18" aria-hidden="true" />
                </button>
                <WatchSetFlow
                  :stories="set.stories"
                  :names="names"
                  @pick="openFilm(`set:${set.number}:${$event}`)"
                />
              </article>
              <CoachStatsPointSources
                v-if="setNumber !== null && sources.length"
                :teams="sources"
                @pick="(key, side) => openFilm(`${key}:${side}`)"
              />
            </section>
          </div>

          <section v-if="hasLeaders" class="stats__leaders">
            <h3>誰得分</h3>
            <div>
              <CoachStatsScorerTable
                v-for="side in SIDES"
                :key="side"
                :leaders="leaders?.[side] ?? []"
                :side="side"
                :name="names[side]"
                :match-id="matchId"
                @film="openFilm(`player:${$event}`)"
              />
            </div>
            <p v-if="known">{{ known }}，其他的沒有算進球員得分。</p>
          </section>

          <CoachStatsMoreSection v-model:open="more">
            <CoachStatsPointSources
              v-if="setNumber === null && sources.length"
              :teams="sources"
              @pick="(key, side) => openFilm(`${key}:${side}`)"
            />
            <button type="button" class="stats__link" @click="openReport('scouting')">
              <span>接發後的第一波進攻<small>誰接發、誰舉球、誰攻擊，每一球都可以補記</small></span
              ><ChevronRight :size="20" aria-hidden="true" />
            </button>
            <CoachStatsBallPaths
              v-if="shownFlights.length"
              :flights="shownFlights"
              :teams="teams"
              @film="pickFlight"
            />
          </CoachStatsMoreSection>
        </template>
      </div>
    </div>
    <UiState
      v-else-if="error"
      kind="error"
      title="統計讀不到"
      :line="error.message"
      :error="error"
      :retrying="pending"
      @retry="retry"
    />
    <div v-else-if="pending" class="stats__body"><UiSkeleton :count="8" row="62px" /></div>
    <UiState v-else title="找不到這場比賽" />

    <Transition name="film">
      <CoachStatsFilmLayer
        v-if="film && shownFilm && match && analytics && !scouting"
        v-model:tab="filmTab"
        :match="match"
        :analytics="analytics"
        :balls="shownFilm.balls"
        :stories="storyById"
        :start="shownFilm.start"
        :title="shownFilm.title"
        :number="shownFilm.number"
        :side="shownFilm.side"
        :tabs="filmTabs"
        from="stats"
        @close="closeFilm"
      />
    </Transition>
  </section>
</template>

<style scoped>
.stats {
  position: relative;
  height: 100%;
  overflow: clip;
}
.stats__scroll {
  height: 100%;
  overflow: hidden auto;
  overscroll-behavior: contain;
  transition:
    transform 280ms var(--ease-out),
    opacity 280ms var(--ease-out);
}
.stats__scroll.under {
  opacity: 0.4;
  transform: translateX(-6%);
}
.film-enter-active {
  transition: transform 280ms var(--ease-out);
}
.film-leave-active {
  transition: transform var(--t-base) var(--ease-in);
}
.film-enter-from,
.film-leave-to {
  transform: translateX(100%);
}
.stats__body {
  max-width: 1200px;
  box-sizing: border-box;
  margin: 0 auto;
  padding: var(--s3) var(--s5) var(--s3);
}
.stats__sets {
  display: grid;
  justify-content: center;
}
/* The two teams meet in the middle, here and in every line below. */
.stats__head {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  margin: var(--s3) 0 var(--s4);
}
.stats__head > div {
  --kit: var(--home);
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: var(--s4);
  padding: var(--s3) var(--s5) var(--s3) var(--s4);
  border-left: 6px solid var(--kit);
  background: var(--surface);
}
.stats__head > .away {
  --kit: var(--away);
  grid-template-columns: auto minmax(0, 1fr);
  padding: var(--s3) var(--s4) var(--s3) var(--s5);
  border-right: 6px solid var(--kit);
  border-left: 0;
  text-align: right;
}
.stats__head h2 {
  overflow: hidden;
  margin: 0;
  font-size: var(--text-2xl);
  font-weight: var(--weight-strong);
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stats__head p {
  min-height: 1.45em;
  margin: 0;
  font-size: var(--text-base);
}
.stats__head .home p,
.stats__head .home h2 {
  grid-column: 1;
}
.stats__head b {
  grid-row: 1 / span 2;
  grid-column: 2;
  font-family: var(--figures);
  font-size: var(--text-score);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1;
}
.stats__head .away b {
  grid-column: 1;
}
.stats__head .away h2,
.stats__head .away p {
  grid-column: 2;
}
.stats .behind {
  color: var(--text-2);
  font-weight: 500;
}
.stats__head > span {
  position: absolute;
  bottom: 6px;
  left: 50%;
  color: var(--text-2);
  font-size: var(--text-xs);
  transform: translateX(-50%);
}
.turn-enter-active,
.turn-leave-active {
  transition:
    opacity var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-out);
}
.turn-enter-from {
  opacity: 0;
  transform: translateY(10px);
}
.turn-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
.stats__board {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--s5) var(--s6);
}
.flows {
  min-width: 0;
  display: grid;
  gap: var(--s4) var(--s6);
}
.flows article > button {
  width: 100%;
  min-height: var(--tap-lg);
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.flows article > button:active {
  background: var(--surface);
}
.flows strong {
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.flows article > button > span {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
}
.flows i {
  color: var(--text-2);
  font-style: normal;
}
.flows article > button > svg {
  margin-left: auto;
  color: var(--text-2);
}
.stats h3 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.stats__leaders {
  margin-top: var(--s6);
}
.stats__leaders > div {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s5) var(--s6);
}
.stats__leaders > p {
  margin: var(--s3) 0 0;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.stats__back {
  min-height: var(--tap-lg);
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: -8px;
  padding: 0 var(--s3) 0 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: var(--weight-strong);
  cursor: pointer;
}
.stats__link {
  min-height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: 0 var(--s4);
  border: 0;
  border-radius: var(--r2);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-weight: var(--weight-strong);
  text-align: left;
  cursor: pointer;
}
.stats__link span {
  display: grid;
}
.stats__link small {
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.stats__link:active {
  background: var(--surface-3);
}
.stats button:focus-visible {
  outline-offset: -2px;
}
@media (max-width: 900px) {
  .stats__leaders > div {
    gap: var(--s5);
  }
}
@media (max-width: 860px) {
  .stats__board {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 700px) {
  .stats__leaders > div {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 620px) {
  .stats__body {
    padding-inline: var(--s4);
  }
  .stats__head > div,
  .stats__head > .away {
    padding-inline: var(--s3);
    column-gap: var(--s2);
  }
  .stats__head h2 {
    font-size: var(--text-lg);
  }
  .stats__head b {
    grid-row: 1;
    font-size: var(--text-3xl);
  }
  .stats__head .home p,
  .stats__head .away p {
    grid-column: 1 / -1;
    font-size: var(--text-sm);
  }
}
@media (prefers-reduced-motion: reduce) {
  .stats__scroll,
  .film-enter-active,
  .film-leave-active {
    transition: none;
  }
  .stats__scroll.under {
    transform: none;
  }
}
</style>
