<script setup lang="ts">
import { usePhone } from '~/composables/app/usePhone'
import type { CoachRouteMapSideLabel } from '~/components/coach/BallRouteMap.vue'
import { ChevronRight, UserRoundPen } from 'lucide-vue-next'
import { ROSTER_POSITION_OPTIONS } from '~/lib/coach/rosterPositions'
import type { CoachPlayerActionEvent } from '~/utils/coach/coachPlayerActions'
import { sceneSpots, zoneName } from '~/utils/court/courtZones'
import { hitVar } from '~/utils/replay/hitColors'
import {
  hitKindLabel,
  hitKindOrder,
  hitLabels,
  knownHitsLine,
  toPlayerActionEvent,
  trackedPeople,
  type MatchHit,
} from '~/utils/coach/playerBoard'
import { rallyStories } from '~/utils/match/rallyStory'
import {
  byPlay,
  hitFilm,
  hitsOf,
  isPairRole,
  landingSpots,
  OUTSIDE,
  pairFilm,
  playerPairs,
  rallyEndings,
  spotsIn,
  type FilmBall,
} from '~/utils/scout/scoutReport'

const route = useRoute()
const router = useRouter()
const matchId = computed(() => String(route.params.matchId))
const analyticsState = useCoachAnalytics(matchId)
const analytics = computed(() => analyticsState.data.value)
const coachMatch = useCoachMatchState(matchId)
const match = computed(() => coachMatch.data.value?.match ?? null)
/** Every finished clip, so an export does not wait for each hit to be opened once. */
const exportClips = computed(
  () =>
    new Map(
      (match.value?.rallies ?? []).flatMap(rally => {
        const clip = rally.submission.clip
        return clip?.status === 'completed' && clip.duration_us
          ? [[rally.id, { clip: { id: clip.id, duration_us: clip.duration_us } }] as const]
          : []
      }),
    ),
)

// What the coach chose. Nothing chosen: the whole match and the player who did the most.
const setChoice = useMatchChoice('players-set', value => /^\d+$/.test(value))
/** A link to a player shows that player, not the list that was open before. */
const linked = { recall: !('player' in route.query) }
const viewChoice = useMatchChoice(
  'view',
  value => value === 'players' || value === 'unnamed' || value === 'teams',
  linked,
)
const playerChoice = useMatchChoice('player')
const teamChoice = useMatchChoice('team')

/** Until somebody is named, the team view is the one that has something to show. */
const firstView = computed(() => {
  const all = analytics.value?.action_events ?? []
  return all.length && !all.some(hit => hit.roster_entry_id) ? 'teams' : 'players'
})
const view = computed({
  get: () => viewChoice.value ?? firstView.value,
  set: value => (viewChoice.value = value === firstView.value ? null : value),
})

const teams = computed(() =>
  (analytics.value?.teams ?? []).map((item, index) => ({
    id: item.id,
    name: item.name,
    side: index === 1 ? ('away' as const) : ('home' as const),
  })),
)
const hits = computed<MatchHit[]>(() => analytics.value?.action_events ?? [])
const setNumbers = computed(() =>
  [
    ...new Set([
      ...(analytics.value?.sets ?? []).map(set => set.set_number),
      ...hits.value.map(hit => hit.set_number),
    ]),
  ].toSorted((left, right) => left - right),
)
/** Null is the whole match. */
const setNumber = computed(() => {
  const chosen = Number(setChoice.value)
  return setNumbers.value.includes(chosen) ? chosen : null
})
/** Matches from before sets were recorded hold everything in one. */
const withoutSets = computed(() => {
  const [only] = analytics.value?.sets ?? []
  return (
    setNumbers.value.length === 1 &&
    Boolean(only) &&
    Object.values(only!.team_points).some(points => points > 50)
  )
})
const setTabs = computed(() => [
  { value: 'all', label: '全場' },
  ...(withoutSets.value || setNumbers.value.length < 2
    ? []
    : setNumbers.value.map(number => ({ value: String(number), label: `第 ${number} 局` }))),
])
const setTab = computed({
  get: () => String(setNumber.value ?? 'all'),
  set: value => (setChoice.value = value === 'all' ? null : value),
})
const inScope = (item: { set_number: number }) =>
  setNumber.value === null || item.set_number === setNumber.value

const setHits = computed(() => hits.value.filter(inScope))
const setTracks = computed(() => (analytics.value?.tracks ?? []).filter(inScope))
const labels = computed(() => hitLabels(hits.value))
const toEvent = (hit: MatchHit) => toPlayerActionEvent(hit, labels.value)
const endings = computed(() => rallyEndings(match.value, analytics.value))
const stories = computed(
  () =>
    new Map(
      (match.value && teams.value.length > 1 ? rallyStories(match.value, analytics.value) : []).map(
        story => [story.rallyId, story],
      ),
    ),
)

const hitsByPlayer = computed(() => {
  const own = new Map<string, MatchHit[]>()
  for (const hit of setHits.value) {
    if (!hit.roster_entry_id) continue
    const list = own.get(hit.roster_entry_id)
    if (list) list.push(hit)
    else own.set(hit.roster_entry_id, [hit])
  }
  return own
})
const touches = computed(
  () => new Map([...hitsByPlayer.value].map(([id, list]) => [id, list.length])),
)
const pointsOf = (id: string) =>
  hitsOf(hitsByPlayer.value.get(id) ?? [], 'points', endings.value).length
const roster = computed(
  () => new Map((analytics.value?.players ?? []).map(player => [player.roster_entry_id, player])),
)
const playersByTeam = computed(
  () =>
    new Map(
      teams.value.map(team => [
        team.id,
        (analytics.value?.players ?? [])
          .filter(player => player.team_id === team.id)
          .toSorted(
            (left, right) =>
              (touches.value.get(right.roster_entry_id) ?? 0) -
                (touches.value.get(left.roster_entry_id) ?? 0) ||
              left.jersey_number.localeCompare(right.jersey_number, 'zh-Hant', { numeric: true }) ||
              left.name.localeCompare(right.name, 'zh-Hant'),
          ),
      ]),
    ),
)
const player = computed(
  () =>
    roster.value.get(playerChoice.value ?? '') ??
    playersByTeam.value.get(teamChoice.value ?? teams.value[0]?.id ?? '')?.[0] ??
    null,
)
const team = computed(() => {
  const id = view.value === 'teams' ? teamChoice.value : player.value?.team_id
  return teams.value.find(item => item.id === id) ?? teams.value[0] ?? null
})
const opponent = computed(
  () =>
    teams.value.find(item => item.id !== team.value?.id) ?? {
      id: '',
      name: '對方',
      side: team.value?.side === 'away' ? ('home' as const) : ('away' as const),
    },
)
function openTeam(id: string) {
  teamChoice.value = id
  if (view.value === 'players')
    playerChoice.value = playersByTeam.value.get(id)?.[0]?.roster_entry_id ?? null
}
function openPlayer(id: string | null) {
  if (id === null) teamChoice.value = team.value?.id ?? null
  else playerChoice.value = id
  view.value = id === null ? 'teams' : 'players'
}

const hitTeam = (hit: MatchHit) =>
  hit.team_id ?? roster.value.get(hit.roster_entry_id ?? '')?.team_id ?? null
const isOwn = computed<(hit: MatchHit) => boolean>(() => {
  const id = view.value === 'teams' ? team.value?.id : player.value?.roster_entry_id
  return view.value === 'teams'
    ? hit => hitTeam(hit) === id
    : hit => hit.roster_entry_id !== null && hit.roster_entry_id === id
})
const subject = computed(() => {
  if (!team.value) return null
  if (view.value === 'teams')
    return {
      key: team.value.id,
      number: null,
      name: team.value.name,
      note: '全隊',
      side: team.value.side,
      hits: setHits.value.filter(isOwn.value),
    }
  const current = player.value
  if (!current) return null
  const position = ROSTER_POSITION_OPTIONS.find(
    option => option.value === current.position && option.value !== 'UNSPECIFIED',
  )
  return {
    key: current.roster_entry_id,
    number: current.jersey_number,
    name: current.name,
    note: position?.label ?? team.value.name,
    side: team.value.side,
    hits: hitsByPlayer.value.get(current.roster_entry_id) ?? [],
  }
})
const best = computed(() => {
  if (view.value !== 'players' || !player.value) return false
  const own = pointsOf(player.value.roster_entry_id)
  return (playersByTeam.value.get(player.value.team_id) ?? []).every(
    item =>
      item.roster_entry_id === player.value!.roster_entry_id ||
      pointsOf(item.roster_entry_id) < own,
  )
})
const reportSets = computed(() =>
  setNumber.value !== null || setTabs.value.length < 2
    ? []
    : setNumbers.value.map(number => ({
        number,
        hits: hits.value.filter(hit => hit.set_number === number && isOwn.value(hit)),
      })),
)

/** Where the open team loses its points. */
const weak = computed(() => {
  const [home, away] = teams.value
  if (view.value !== 'teams' || !home || !away || !analytics.value || !team.value) return null
  return sceneSpots(
    { ...analytics.value, action_events: setHits.value },
    { home, away },
    { side: team.value.side, rosterEntryId: null, show: 'weak' },
  )
})

const scouting = useScouting(
  () => match.value,
  () => analytics.value,
)
const hitById = computed(() => new Map(hits.value.map(hit => [hit.id, hit])))
const pairs = computed(() =>
  view.value === 'players' && player.value && !scouting.error.value
    ? playerPairs(
        scouting.rows.value.filter(
          row =>
            row.teamId === player.value!.team_id &&
            (setNumber.value === null || row.setNumber === setNumber.value),
        ),
        player.value.roster_entry_id,
        id => (id && hitById.value.get(id)?.outcome) || null,
      )
    : [],
)
const personOf = (id: string | null | undefined) => {
  const found = roster.value.get(id ?? '')
  return found ? { jersey: found.jersey_number, name: found.name } : null
}

/* ---- The balls behind a figure, a zone or a pair ---- */
const { film, open: openFilm, close: closeFilm } = useScoutFilm()
const KIND_LABELS: Record<string, string> = {
  points: '得分',
  errors: '失誤丟分',
  weak: '丟分',
  all: '全部觸球',
}
const kindLabel = (key: string) => KIND_LABELS[key] ?? hitKindLabel(key)
const opened = computed(() => {
  const key = film.value
  const own = subject.value
  if (!key || !own) return null
  const toFilm = (hit: MatchHit) =>
    hitFilm(
      hit,
      labels.value.get(hit.id) ?? hitKindLabel(hit.action_key),
      endings.value,
      view.value === 'teams' ? personOf(hit.roster_entry_id) : null,
    )
  const [role = '', partner = ''] = key.split(':')
  const group = isPairRole(role) ? pairs.value.find(item => item.role === role) : undefined
  if (isPairRole(role)) {
    const pair = [...(group?.known ?? []), ...(group?.rest ?? [])].find(
      item => item.partner === partner,
    )
    const other = personOf(partner)?.jersey
    const number = own.number ?? ''
    return {
      kind: '',
      zone: null,
      start: null,
      events: [] as CoachPlayerActionEvent[],
      narrowed: other
        ? role === 'to' || role === 'after'
          ? `${number} 號 → ${other} 號`
          : `${other} 號 → ${number} 號`
        : '看不出是誰舉的球',
      balls: (pair?.rows ?? []).map(row =>
        pairFilm(
          row,
          role,
          (row.attackId && hitById.value.get(row.attackId)) || null,
          endings.value,
          personOf(row.attackerId),
        ),
      ),
    }
  }
  const start = role === 'hit' ? partner : null
  const [kind = 'all', zone = null] = start ? ['all'] : key.split('@')
  const from =
    kind === 'weak'
      ? setHits.value.filter(hit => weak.value?.some(spot => spot.id === hit.id))
      : hitsOf(own.hits, kind, endings.value)
  const inZone = zone
    ? spotsIn(kind === 'weak' ? (weak.value ?? []) : landingSpots(from, endings.value), zone)
    : null
  const shown = from.filter(hit => !inZone || inZone.has(hit.id)).toSorted(byPlay)
  const [row = 0, column = 0] = (zone ?? '').split('-').map(Number)
  return {
    kind,
    zone,
    start,
    events: shown.map(toEvent),
    narrowed: !zone ? null : zone === OUTSIDE ? '出界的球' : `落在${zoneName({ row, column })}`,
    balls: shown.map(toFilm),
  }
})
/** While the layer leaves it still shows what it had. */
const shownFilm = shallowRef(opened.value)
watch(opened, value => value && (shownFilm.value = value))
const filmTabs = computed(() => {
  const own = subject.value?.hits ?? []
  const present = [...new Set(own.map(hit => hit.action_key))].toSorted(
    (left, right) => hitKindOrder(left) - hitKindOrder(right),
  )
  return ['points', 'errors', ...present, 'all']
    .map(key => ({
      value: key,
      label: key === 'all' ? '全部' : kindLabel(key),
      count: hitsOf(own, key, endings.value).length,
      ...(present.includes(key) ? { dot: hitVar(key) } : {}),
    }))
    .filter(item => item.count)
})
const filmTab = computed({ get: () => shownFilm.value?.kind ?? '', set: value => openFilm(value) })
const exportName = computed(() => {
  const kind = shownFilm.value?.kind ?? ''
  const name = kind === 'points' ? '得分精華' : kindLabel(kind)
  return [name, shownFilm.value?.narrowed].filter(Boolean).join('，')
})
const winningIds = computed(() =>
  shownFilm.value?.kind === 'points'
    ? new Set(shownFilm.value.events.map(event => event.id))
    : undefined,
)

/* ---- One hit with everything around it, to correct who hit it ---- */
// The rally of a hit is only asked for when the hit is opened.
/** The open hit is in the address as well: back closes it, and a link opens it. */
const openId = ref(typeof route.query.hit === 'string' ? route.query.hit : null)
const openHit = computed(() => {
  const hit = openId.value ? hitById.value.get(openId.value) : undefined
  return hit ? toEvent(hit) : null
})
const rally = useRallyReplay(computed(() => openHit.value?.rallyId ?? null))
const rallyEvents = computed(() =>
  openHit.value
    ? hits.value
        .filter(hit => hit.rally_id === openHit.value?.rallyId)
        .toSorted(byPlay)
        .map(toEvent)
    : [],
)
watch(
  () => route.query.hit,
  hit => (openId.value = typeof hit === 'string' ? hit : null),
)
const { path } = route
function open(event: Pick<CoachPlayerActionEvent, 'id'>) {
  const another = openId.value !== null
  openId.value = event.id
  const query = { ...route.query, hit: event.id }
  void (another ? router.replace({ query }) : router.push({ query }))
}
function close() {
  if (openId.value === null) return
  openId.value = null
  const current = router.currentRoute.value
  if (current.path !== path || !current.query.hit) return
  const { hit: _hit, ...query } = current.query
  const previous: unknown = window.history.state?.back
  // Opened here: go back over it. Opened by a link: there is nothing of ours to go back to.
  if (typeof previous === 'string' && previous === router.resolve({ path, query }).fullPath)
    router.back()
  else void router.replace({ query })
}
/** From an open hit to the people of its rally. One change of address, so back returns to the hit. */
function namePeople() {
  const hit = openHit.value
  if (!hit) return
  const { hit: _hit, who: _who, person: _person, ...query } = router.currentRoute.value.query
  openId.value = null
  void router.push({
    query: {
      ...query,
      'players-set': String(hit.setNumber),
      view: 'unnamed',
      for: hit.id,
      ...(hit.trackId < 0 ? {} : { person: `${hit.analysisRunId}:${hit.trackId}` }),
    },
  })
}
/** The coach came from this hit to say who is who in its rally. */
const forHit = computed(() =>
  typeof route.query.for === 'string' ? (hitById.value.get(route.query.for) ?? null) : null,
)
function leaveHit(back: boolean) {
  const { for: hit, ...query } = router.currentRoute.value.query
  void router.replace({ query: { ...query, ...(back ? { hit, view: undefined } : {}) } })
}
const sideLabels = computed<{ left: CoachRouteMapSideLabel; right: CoachRouteMapSideLabel }>(() => {
  const label = (
    item: { name: string; side: string } | null | undefined,
  ): CoachRouteMapSideLabel => ({
    teamShortName: item?.name ?? '',
    teamName: item?.name,
    tone: item?.side === 'away' ? 'red' : 'blue',
  })
  return { left: label(team.value), right: label(opponent.value) }
})
const correction = useHitActorCorrection({
  event: openHit,
  replay: rally.replay,
  saved: () => Promise.all([rally.reload(), analyticsState.refresh()]),
})
const actorOptions = computed(() =>
  (analytics.value?.players ?? []).map(item => {
    const seen = correction.availableIds.value?.has(item.roster_entry_id) ?? true
    return {
      id: item.roster_entry_id,
      label: `#${item.jersey_number} ${item.name}`,
      teamId: item.team_id,
      teamLabel: teams.value.find(other => other.id === item.team_id)?.name ?? '',
      jerseyNumber: item.jersey_number,
      playerName: item.name,
      position: item.position,
      disabled: !seen,
      disabledReason: seen
        ? undefined
        : correction.unnamedSeen.value
          ? '還沒指定是畫面中的哪一位'
          : '這時不在畫面中',
    }
  }),
)

const known = computed(() => knownHitsLine(setHits.value))
const unnamed = computed(() => trackedPeople(setHits.value, setTracks.value).unnamed.length)

const detail = useTemplateRef<HTMLElement>('detail')
useKeptScroll(`${matchId.value}:players:detail`, detail)
const subjectKey = computed(() => (subject.value ? `${view.value}:${subject.value.key}` : null))
/** Whose place in the page was kept. */
const shownSubject = useState<string | null>(`players-shown:${matchId.value}`, () => null)
watch([detail, subjectKey], () => {
  if (detail.value && shownSubject.value !== subjectKey.value) detail.value.scrollTop = 0
  shownSubject.value = subjectKey.value
})
const canCorrect = (ball: FilmBall) => ball.hitId !== null
const phone = usePhone()
</script>

<template>
  <section class="players">
    <h1 class="page-heading" tabindex="-1">球員</h1>
    <template v-if="analytics">
      <CoachStatsNamePeople
        v-if="view === 'unnamed'"
        :match="match"
        :analytics="analytics"
        :hits="setHits"
        :tracks="setTracks"
        :labels="labels"
        :for-hit="forHit"
        @close="view = 'players'"
        @back="leaveHit(true)"
        @everyone="leaveHit(false)"
        @changed="analyticsState.refresh()"
      />
      <div v-else class="players__page" :class="{ under: film }" :inert="Boolean(film)">
        <CoachStatsPlayerPicker
          class="players__picker"
          :teams="teams"
          :team-id="team?.id ?? null"
          :players="playersByTeam.get(team?.id ?? '') ?? []"
          :touches="touches"
          :selected-id="view === 'players' ? (player?.roster_entry_id ?? null) : null"
          @team="openTeam"
          @pick="openPlayer"
        />
        <div v-if="phone && setTabs.length > 1" class="players__sets">
          <UiSelect v-model="setTab" :options="setTabs" aria-label="看哪一局" />
        </div>
        <UiTabs
          v-else-if="setTabs.length > 1"
          v-model="setTab"
          class="players__sets"
          :options="setTabs"
          as="filter"
          aria-label="看哪一局"
        />
        <div v-if="subject" class="players__main">
          <Transition name="who" mode="out-in">
            <header :key="subjectKey ?? ''" class="players__who">
              <CoachStatsShirt
                v-if="subject.number"
                :number="subject.number"
                :side="subject.side"
                large
              />
              <i v-else :style="{ background: `var(--${subject.side})` }" />
              <div>
                <h2>{{ subject.name }}</h2>
                <p>{{ subject.note }}</p>
              </div>
            </header>
          </Transition>
          <div ref="detail" class="players__detail">
            <CoachStatsPlayerReport
              v-if="subject.hits.length"
              :key="`${subjectKey}:${setTab}`"
              :subject="subject"
              :own="team?.name ?? ''"
              :opponent="opponent"
              :endings="endings"
              :labels="labels"
              :best="best"
              :pairs="pairs"
              :player-of="personOf"
              :sets="reportSets"
              :weak="weak"
              @film="openFilm"
              @set="setTab = String($event)"
            >
              <template #more>
                <button
                  v-if="scouting.error.value"
                  type="button"
                  class="link"
                  @click="scouting.refresh()"
                >
                  <span>誰舉球給誰讀不到<small>再試一次</small></span
                  ><ChevronRight :size="20" aria-hidden="true" />
                </button>
                <button v-if="unnamed" type="button" class="link" @click="view = 'unnamed'">
                  <span
                    >補上球員名字<small>{{ known }}</small></span
                  ><ChevronRight :size="20" aria-hidden="true" />
                </button>
              </template>
            </CoachStatsPlayerReport>
            <UiState
              v-else
              :title="`${subject.number ? `${subject.number} 號 ` : ''}${subject.name} 沒有球`"
              :line="setNumber === null ? '選其他球員。' : '看全場，或選其他球員。'"
            />
          </div>
        </div>
        <UiState v-else title="還沒有擊球紀錄" line="回合分析完成後會出現在這裡。" />
      </div>
      <Transition name="film">
        <CoachStatsFilmLayer
          v-if="film && shownFilm && match && subject && view !== 'unnamed'"
          v-model:tab="filmTab"
          :match="match"
          :analytics="analytics"
          :balls="shownFilm.balls"
          :stories="stories"
          :start="shownFilm.start"
          :title="subject.name"
          :number="subject.number"
          :side="subject.side"
          :tabs="filmTabs"
          :narrowed="shownFilm.narrowed"
          :focus="view === 'players' ? player?.roster_entry_id : null"
          from="players"
          @close="closeFilm"
          @widen="openFilm(shownFilm.kind || 'all')"
        >
          <template #bar="{ ball }">
            <UiIconButton
              v-if="canCorrect(ball)"
              label="不是這個人？改球員"
              @click="open({ id: ball.hitId! })"
              ><UserRoundPen :size="19"
            /></UiIconButton>
          </template>
          <template v-if="shownFilm.kind" #foot>
            <CoachHighlightExport
              :match-id="matchId"
              :events="shownFilm.events"
              :winning-ids="winningIds"
              :replays="exportClips"
              :subject-label="subject.number ? `#${subject.number} ${subject.name}` : subject.name"
              :filter-label="exportName"
              :loading="!match"
            />
          </template>
        </CoachStatsFilmLayer>
      </Transition>
    </template>

    <UiState
      v-else-if="analyticsState.error.value"
      kind="error"
      title="球員讀不到"
      :line="analyticsState.error.value.message"
      :error="analyticsState.error.value"
      :retrying="analyticsState.pending.value"
      @retry="analyticsState.refresh"
    />
    <!-- The frame of the page is there from the start; only what is inside is on its way. -->
    <div v-else-if="analyticsState.pending.value" class="players__page" aria-hidden="true">
      <div class="players__picker players__wait"><UiSkeleton :count="10" row="52px" /></div>
      <div class="players__detail">
        <UiSkeleton :count="1" row="64px" />
        <UiSkeleton shape="panel" class="wait__court" />
      </div>
    </div>
    <UiState v-else title="找不到這場比賽" />

    <CoachEventReplayDialog
      :match-id="matchId"
      :open="openHit !== null"
      :event="openHit"
      :events="rallyEvents"
      :replay="rally.replay.value"
      :side-labels="sideLabels"
      :loading="rally.pending.value"
      :error="rally.error.value"
      :unnamed-seen="correction.unnamedSeen.value"
      :actor-options="actorOptions"
      :selected-actor-id="correction.actorId.value"
      :actor-correction-pending="correction.pending.value"
      :actor-correction-error="correction.error.value"
      @close="close"
      @select="open"
      @correct-actor="correction.correct"
      @retry="rally.retry"
      @name-people="namePeople"
    />
  </section>
</template>

<style scoped>
.players {
  position: relative;
  height: 100%;
  overflow: clip;
}
.players__page {
  position: relative;
  height: 100%;
  display: grid;
  grid-template-columns: clamp(248px, 23vw, 304px) minmax(0, 1fr);
}
.players__sets {
  position: absolute;
  z-index: 1;
  top: var(--s3);
  right: var(--s5);
}
.players__main {
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}
/* The name stays while the page below it moves; the tabs of the sets stand beside it. */
.players__who {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s3) 340px var(--s2) var(--s5);
}
.players__who > i {
  width: 6px;
  height: 52px;
  flex: none;
}
.players__who div {
  min-width: 0;
}
.players__who h2 {
  overflow: hidden;
  margin: 0;
  font-size: var(--text-2xl);
  font-weight: var(--weight-strong);
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.players__who p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.who-enter-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.who-leave-active {
  transition: opacity var(--t-press) var(--ease-in);
}
.who-enter-from {
  opacity: 0;
  transform: translateX(-10px);
}
.who-leave-to {
  opacity: 0;
}
.players__detail {
  min-width: 0;
  min-height: 0;
  padding: var(--s1) var(--s5) 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.players__wait {
  border-right: 1px solid var(--line);
  overflow: hidden;
}
.wait__court {
  margin-top: var(--s4);
  aspect-ratio: 2;
}
.link {
  width: 100%;
  min-height: 60px;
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
.link span {
  display: grid;
}
.link small {
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.link:active {
  background: var(--surface-3);
}
/* The film comes in over the page from where the arrows of the figures point to. */
.players__page {
  transition:
    transform 280ms var(--ease-out),
    opacity 280ms var(--ease-out);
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
.players__page.under {
  opacity: 0.4;
  transform: translateX(-6%);
}
@media (prefers-reduced-motion: reduce) {
  .players__page,
  .film-enter-active,
  .film-leave-active {
    transition: none;
  }
  .players__page.under {
    transform: none;
  }
}
@media (max-width: 960px) {
  .players__page {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
  }
  .players__picker {
    min-width: 0;
  }
  .players__sets {
    top: var(--s2);
    right: var(--s3);
  }
  .players__who {
    padding-right: var(--s5);
  }
}
/* A phone: who and which set in one row, the people in the next, and the rest is theirs. */
@media (max-width: 760px) {
  .players__picker :deep(.picker__teams) {
    width: calc(100% - 124px);
    padding-right: 0;
  }
  .players__sets {
    top: var(--s2);
    right: var(--s3);
    width: 112px;
  }
  .players__who {
    gap: var(--s3);
    padding: var(--s2) var(--s4) 0;
  }
  .players__who > i {
    height: 26px;
  }
  .players__who p {
    display: none;
  }
  .players__who h2 {
    font-size: var(--text-lg);
  }
  .players__who :deep(.shirt) {
    width: 40px;
    height: 32px;
    font-size: var(--text-lg);
    line-height: 32px;
  }
  .players__detail {
    padding: 0 var(--s4) var(--s4);
  }
}
</style>
