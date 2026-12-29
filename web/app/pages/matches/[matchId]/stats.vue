<script setup lang="ts">
import { usePhone } from '~/composables/app/usePhone'
import { ChevronRight } from 'lucide-vue-next'
import type { Flight } from '~/utils/court/flights'
import { hitKindLabel, knownHitsLine } from '~/utils/coach/playerBoard'
import { isEarned } from '~/utils/replay/pointPlay'
import { rallyStories } from '~/utils/match/rallyStory'
import { hitFilm, rallyEndings, rallyFilm, type FilmBall } from '~/utils/scout/scoutReport'
import {
  lineKey,
  matchOfSet,
  POINT_SOURCES,
  scorerFilm,
  teamFilms,
  teamStrengths,
} from '~/utils/scout/scoutTeams'
import { stageLeaders, type Side } from '~/utils/stage/stageHighlights'
import {
  liveCaptureId,
  stageSets,
  stageTeamRows,
  stageTeams,
  type StageTeamRow,
} from '~/utils/stage/stagePresentation'

const route = useRoute()
/** One question at a time, each on a page that fits the screen. */
const VIEWS = [
  { value: 'teams', label: '兩隊比較' },
  { value: 'points', label: '得分' },
  { value: 'paths', label: '球路' },
  { value: 'first', label: '接發進攻' },
]
const viewChoice = useMatchChoice('view', value => VIEWS.some(item => item.value === value))
const view = computed({
  // Links from before name the report.
  get: () => viewChoice.value ?? (route.query.report === 'scouting' ? 'first' : 'teams'),
  set: value => (viewChoice.value = value === 'teams' && !route.query.report ? null : value),
})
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
const { flights, ready: flightsReady } = useBallFlights(
  matchId,
  analytics,
  computed(() => view.value === 'paths'),
)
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
const phone = usePhone()
</script>

<template>
  <section class="stats">
    <h1 class="page-heading" tabindex="-1">統計</h1>
    <div
      v-if="match && analytics && teams"
      class="stats__page"
      :class="{ under: film }"
      :inert="Boolean(film)"
    >
      <header class="stats__head">
        <p
          class="stats__score"
          :aria-label="`${names.home} ${result.home} 比 ${result.away} ${names.away}`"
        >
          <strong class="home">{{ names.home }}</strong>
          <b :class="{ behind: result.home < result.away }">{{ result.home }}</b>
          <b :class="{ behind: result.away < result.home }">{{ result.away }}</b>
          <strong class="away">{{ names.away }}</strong>
          <span v-if="inPlay">比賽中</span>
        </p>
        <UiTabs
          v-model="view"
          class="stats__views"
          variant="line"
          :fill="phone"
          :options="VIEWS"
          as="filter"
          aria-label="看什麼"
        />
        <div v-if="phone && setTabs.length > 1 && view !== 'first'" class="stats__sets">
          <UiSelect v-model="setTab" :options="setTabs" aria-label="看哪一局" />
        </div>
        <UiTabs
          v-else-if="setTabs.length > 1 && view !== 'first'"
          v-model="setTab"
          class="stats__sets"
          :options="setTabs"
          as="filter"
          aria-label="看哪一局"
        />
      </header>
      <div ref="page" class="stats__scroll" :class="view">
        <div v-if="view === 'first'" class="stats__body">
          <ScoutAnalysis :key="matchId" :match="match" :analytics="analytics" />
        </div>
        <UiState v-else-if="!rows.length" title="還沒有統計" line="回合分析完成後會出現在這裡。" />
        <div v-else-if="view === 'teams'" class="stats__body stats__board">
          <div>
            <p class="stats__strengths">
              <span>{{ strengths.home.join('，') }}</span
              ><span>{{ strengths.away.join('，') }}</span>
            </p>
            <CoachStatsTeamCompare :rows="rows" :names="names" @pick="pickRow" />
          </div>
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
          </section>
        </div>
        <div v-else-if="view === 'points'" class="stats__body">
          <CoachStatsPointSources
            v-if="sources.length"
            :teams="sources"
            @pick="(key, side) => openFilm(`${key}:${side}`)"
          />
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
        </div>
        <template v-else>
          <CoachStatsBallPaths
            v-if="shownFlights.length"
            :flights="shownFlights"
            :teams="teams"
            @film="pickFlight"
          />
          <UiSkeleton v-else-if="!flightsReady" :count="6" row="70px" />
          <UiState v-else title="還沒有球路" line="分析完成後，發球和殺球的路線會出現在這裡。" />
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
        v-if="film && shownFilm && match && analytics"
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
.stats__page {
  height: 100%;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  transition:
    transform 280ms var(--ease-out),
    opacity 280ms var(--ease-out);
}
.stats__page.under {
  opacity: 0.4;
  transform: translateX(-6%);
}
.stats__scroll {
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.stats__scroll.paths {
  overflow: hidden;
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
  max-width: 1280px;
  box-sizing: border-box;
  margin: 0 auto;
  padding: var(--s4) var(--s5) var(--s5);
}
/* Whose match, what is looked at and which set: one line that stays. */
.stats__head {
  min-height: 60px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0 var(--s4);
  padding: 0 var(--s5);
  border-bottom: 1px solid var(--line);
}
.stats__score {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0;
}
.stats__score strong {
  min-width: 0;
  overflow: hidden;
  padding: 2px 0 2px var(--s2);
  border-left: 4px solid var(--home);
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stats__score .away {
  padding: 2px var(--s2) 2px 0;
  border-right: 4px solid var(--away);
  border-left: 0;
}
.stats__score b {
  font-family: var(--figures);
  font-size: var(--text-2xl);
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.stats__score b + b::before {
  margin-right: var(--s2);
  color: var(--text-2);
  content: ':';
  font-weight: 400;
}
.stats__score span {
  color: var(--text-2);
  font-size: var(--text-sm);
  white-space: nowrap;
}
.stats__sets {
  justify-self: end;
}
.stats__strengths {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.stats .behind {
  color: var(--text-2);
  font-weight: 500;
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
@media (max-width: 1080px) {
  .stats__head {
    grid-template-columns: minmax(0, 1fr) auto;
    padding: var(--s2) var(--s4) 0;
  }
  .stats__views {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
@media (max-width: 760px) {
  .stats__head {
    min-height: 0;
    padding: var(--s1) var(--s3) 0;
  }
  .stats__score {
    min-height: var(--tap);
  }
  .stats__score b {
    font-size: var(--text-xl);
  }
  .stats__sets {
    width: 112px;
  }
  .stats__body {
    padding: var(--s3) var(--s4) var(--s4);
  }
  .stats__leaders {
    margin-top: var(--s5);
  }
}
@media (prefers-reduced-motion: reduce) {
  .stats__page,
  .film-enter-active,
  .film-leave-active {
    transition: none;
  }
  .stats__page.under {
    transform: none;
  }
}
</style>
