<script setup lang="ts">
import type { CoachRouteMapSideLabel } from '~/components/CoachBallRouteMap.vue'
import { ROSTER_POSITION_OPTIONS } from '~/lib/rosterPositions'
import { useLocalStorage } from '@vueuse/core'
import { sceneSpots, type ZoneSpot } from '~/utils/courtZones'
import { ChevronLeft, ChevronRight, SkipBack, SkipForward, UserRoundPen } from 'lucide-vue-next'
import { formatActionTime, type CoachPlayerActionEvent } from '~/utils/coachPlayerActions'
import { hitVar } from '~/utils/hitColors'
import { pointPlays } from '~/utils/pointPlay'
import {
  byRally,
  hitKindLabel,
  hitKindOrder,
  hitLabels,
  hitsLine,
  hitsOfTrack,
  knownHitsLine,
  tallyByPlayer,
  tallyHits,
  toPlayerActionEvent,
  trackedPeople,
  trackKey,
  type MatchHit,
} from '~/utils/playerBoard'

const route = useRoute()
const router = useRouter()
const matchId = computed(() => String(route.params.matchId))
const analyticsState = useCoachAnalytics(matchId)
const analytics = computed(() => analyticsState.data.value)
const coachMatch = useCoachMatchState(matchId)
/** Every finished clip, so an export does not wait for each hit to be opened once. */
const exportClips = computed(
  () =>
    new Map(
      (coachMatch.data.value?.match.rallies ?? []).flatMap(rally => {
        const clip = rally.submission.clip
        return clip?.status === 'completed' && clip.duration_us
          ? [[rally.id, { clip: { id: clip.id, duration_us: clip.duration_us } }] as const]
          : []
      }),
    ),
)

// What the coach chose. Nothing chosen: the whole match and the player who did the most.
const setChoice = useMatchChoice('players-set', value => /^\d+$/.test(value))
/** A link to a player shows that player, not the list or kind of hit that was open before. */
const linked = { recall: !('player' in route.query) }
const viewChoice = useMatchChoice(
  'view',
  value => value === 'players' || value === 'unnamed' || value === 'teams',
  linked,
)
const playerChoice = useMatchChoice('player')
const teamChoice = useMatchChoice('team')
const personChoice = useMatchChoice('person')
const whoChoice = useMatchChoice('who', value => value === 'named')
const actionChoice = useMatchChoice('action', undefined, linked)

/** Until somebody is named, the team view is the one that has something to show. */
const firstView = computed(() => {
  const all = analytics.value?.action_events ?? []
  return all.length && !all.some(hit => hit.roster_entry_id) ? 'teams' : 'players'
})
const view = computed({
  get: () => viewChoice.value ?? firstView.value,
  set: value => (viewChoice.value = value === firstView.value ? null : value),
})

const teams = computed(() => analytics.value?.teams ?? [])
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

// Counted once per set, not once per row.
const setHits = computed(() => hits.value.filter(inScope))
const tallies = computed(() => tallyByPlayer(setHits.value))
const setTracks = computed(() => (analytics.value?.tracks ?? []).filter(inScope))
const labels = computed(() => hitLabels(hits.value))
const toEvent = (hit: MatchHit) => toPlayerActionEvent(hit, labels.value)
const people = computed(() => trackedPeople(setHits.value, setTracks.value))
/** The answer of the pages before has no people in it; the own one is on its way. */
const peopleComing = computed(
  () => !setTracks.value.length && setHits.value.some(hit => hit.track_id !== null),
)
const who = computed({
  get: () => (shownPeople.value.named.length ? (whoChoice.value ?? 'unnamed') : 'unnamed'),
  set: value => (whoChoice.value = value === 'named' ? value : null),
})
/** The coach came from this hit to say who is who in its rally. */
const forHit = computed(() =>
  typeof route.query.for === 'string'
    ? (hits.value.find(hit => hit.id === route.query.for) ?? null)
    : null,
)
const shownPeople = computed(() => {
  const rallyId = forHit.value?.rally_id
  if (!rallyId) return people.value
  return trackedPeople(
    hits.value.filter(hit => hit.rally_id === rallyId),
    (analytics.value?.tracks ?? []).filter(item => item.rally_id === rallyId),
    { everyone: true },
  )
})
const whoTabs = computed(() => [
  { value: 'unnamed', label: '還沒指定', count: shownPeople.value.unnamed.length },
  { value: 'named', label: '已指定', count: shownPeople.value.named.length },
])
const peopleByRally = computed(() =>
  byRally(who.value === 'named' ? shownPeople.value.named : shownPeople.value.unnamed),
)
function leaveHit(back: boolean) {
  const { for: hit, ...query } = router.currentRoute.value.query
  void router.replace({ query: { ...query, ...(back ? { hit, view: undefined } : {}) } })
}
/** Resolve the entire rally before filtering by player. A teammate can be the scorer. */
const scorers = computed(() => {
  const match = coachMatch.data.value?.match
  const ids = new Map<string, string>()
  if (!match || match.id !== matchId.value || analytics.value?.match.id !== match.id) return ids
  const plays = pointPlays(analytics.value)
  for (const rally of match.rallies) {
    const { winning } = plays.resolve(rally)
    if (winning?.roster_entry_id) ids.set(winning.id, winning.roster_entry_id)
  }
  return ids
})
const pointsOf = computed(() => {
  const points = new Map<string, number>()
  for (const hit of setHits.value)
    if (hit.roster_entry_id && scorers.value.get(hit.id) === hit.roster_entry_id)
      points.set(hit.roster_entry_id, (points.get(hit.roster_entry_id) ?? 0) + 1)
  return points
})
const playersByTeam = computed(
  () =>
    new Map(
      teams.value.map(team => [
        team.id,
        (analytics.value?.players ?? [])
          .filter(player => player.team_id === team.id)
          .toSorted(
            (left, right) =>
              (pointsOf.value.get(right.roster_entry_id) ?? 0) -
                (pointsOf.value.get(left.roster_entry_id) ?? 0) ||
              (tallies.value.get(right.roster_entry_id)?.total ?? 0) -
                (tallies.value.get(left.roster_entry_id)?.total ?? 0) ||
              left.jersey_number.localeCompare(right.jersey_number, 'zh-Hant', { numeric: true }) ||
              left.name.localeCompare(right.name, 'zh-Hant'),
          ),
      ]),
    ),
)
const teamOfPlayer = computed(
  () => new Map((analytics.value?.players ?? []).map(player => [player.roster_entry_id, player])),
)
const kitOf = (teamId: string | null | undefined) =>
  !teamId
    ? 'var(--line-2)'
    : teams.value.findIndex(team => team.id === teamId) === 1
      ? 'var(--away)'
      : 'var(--home)'
const teamName = (teamId: string | null | undefined) =>
  teams.value.find(team => team.id === teamId)?.name ?? null

const player = computed(
  () =>
    teamOfPlayer.value.get(playerChoice.value ?? '') ??
    teams.value.flatMap(team => playersByTeam.value.get(team.id) ?? [])[0] ??
    null,
)
const team = computed(
  () => teams.value.find(item => item.id === teamChoice.value) ?? teams.value[0] ?? null,
)
/** Stays open after a name was given, although the person has left the list. */
const track = computed(
  () => setTracks.value.find(item => trackKey(item) === personChoice.value) ?? null,
)
// The person shown first is chosen as well: when others are named, the page must not move on to
// somebody else under the finger of the coach.
watch(
  [view, setTracks, people],
  () => {
    if (view.value !== 'unnamed' || track.value) return
    const first = peopleByRally.value[0]?.people[0] ?? shownPeople.value.named[0]
    if (first) personChoice.value = first.key
  },
  { immediate: true },
)
const selectedTrackKey = computed(() => (track.value ? trackKey(track.value) : null))

const hitTeam = (hit: MatchHit) =>
  hit.team_id ?? teamOfPlayer.value.get(hit.roster_entry_id ?? '')?.team_id ?? null
const subject = computed(() => {
  if (view.value === 'unnamed') {
    if (!track.value) return null
    const own = hitsOfTrack(setHits.value, selectedTrackKey.value!)
    const named = teamOfPlayer.value.get(track.value.roster_entry_id ?? '')
    const teamId =
      named?.team_id ?? track.value.team_id ?? own.find(hit => hit.team_id)?.team_id ?? null
    return {
      key: selectedTrackKey.value!,
      teamId,
      number: named?.jersey_number ?? '?',
      name: named?.name ?? '還不知道是誰',
      note: [teamName(teamId), `第 ${track.value.rally_ordinal} 球`].filter(Boolean).join(' · '),
      hits: own,
    }
  }
  if (view.value === 'teams') {
    const current = team.value
    if (!current) return null
    return {
      key: current.id,
      teamId: current.id,
      number: null,
      name: current.name,
      note: `${playersByTeam.value.get(current.id)?.length ?? 0} 名球員`,
      hits: setHits.value.filter(hit => hitTeam(hit) === current.id),
    }
  }
  const current = player.value
  if (!current) return null
  const position = ROSTER_POSITION_OPTIONS.find(
    option => option.value === current.position && option.value !== 'UNSPECIFIED',
  )
  return {
    key: current.roster_entry_id,
    teamId: current.team_id,
    number: current.jersey_number,
    name: current.name,
    note: [teamName(current.team_id), position?.label].filter(Boolean).join(' · '),
    hits: setHits.value.filter(hit => hit.roster_entry_id === current.roster_entry_id),
  }
})
/** The name at a hit of the open person. It is only a hint: the people are told apart by side. */
const suggestion = computed(() => {
  if (view.value !== 'unnamed' || !subject.value || track.value?.roster_entry_id) return null
  for (const hit of subject.value.hits) {
    const named = teamOfPlayer.value.get(hit.roster_entry_id ?? '')
    if (named && (!subject.value.teamId || named.team_id === subject.value.teamId))
      return { id: named.roster_entry_id, label: `#${named.jersey_number} ${named.name}` }
  }
  return null
})
const subjectTally = computed(() => tallyHits(subject.value?.hits ?? []))
const known = computed(() => knownHitsLine(setHits.value))

const events = computed(() =>
  (subject.value?.hits ?? [])
    .map(toEvent)
    .toSorted(
      (left, right) =>
        left.setNumber - right.setNumber ||
        left.rallyOrdinal - right.rallyOrdinal ||
        Number(BigInt(left.anchorTimeUs) - BigInt(right.anchorTimeUs)),
    ),
)
const kinds = computed(() =>
  Object.entries(subjectTally.value.counts)
    .map(([key, count]) => {
      const own = events.value.filter(event => event.actionKey === key)
      const won = own.filter(event => event.outcome === 'won').length
      const lost = own.filter(event => event.outcome === 'lost').length
      return {
        key,
        label: hitKindLabel(key),
        count,
        rate: won + lost > 2 ? Math.round((won / (won + lost)) * 100) : null,
      }
    })
    .toSorted((left, right) => hitKindOrder(left.key) - hitKindOrder(right.key)),
)
const pointIds = computed(() => {
  const ids = new Set<string>()
  const id = view.value === 'players' && player.value?.roster_entry_id
  if (id)
    for (const event of events.value) if (scorers.value.get(event.id) === id) ids.add(event.id)
  return ids
})
/** An explicit choice of points stays empty if the next player has none. */
const kind = computed({
  get: () => {
    const chosen = actionChoice.value
    if (view.value === 'players' && (chosen === 'points' || (!chosen && pointIds.value.size)))
      return 'points'
    return chosen && kinds.value.some(item => item.key === chosen) ? chosen : 'all'
  },
  set: value => (actionChoice.value = value),
})
const kindLabel = computed(() =>
  kind.value === 'points'
    ? '得分精華'
    : (kinds.value.find(item => item.key === kind.value)?.label ?? '全部觸球'),
)
const shownEvents = computed(() => {
  if (kind.value === 'points') return events.value.filter(event => pointIds.value.has(event.id))
  if (kind.value === 'all') return events.value
  return events.value.filter(event => event.actionKey === kind.value)
})
/**
 * Teams change ends, so every route is turned until the own team plays from left to right. Only
 * then can the hits of two sets lie on one court.
 */
const turned = (point: { x: number; y: number } | null) =>
  point && { x: 1 - point.x, y: 1 - point.y }
const courtEvents = computed(() =>
  shownEvents.value.map(event =>
    event.courtSide === 'right'
      ? {
          ...event,
          courtSide: 'left' as const,
          routeStart: turned(event.routeStart),
          routeEnd: turned(event.routeEnd),
        }
      : event,
  ),
)
const sideLabels = computed<{ left: CoachRouteMapSideLabel; right: CoachRouteMapSideLabel }>(() => {
  const own = subject.value?.teamId ?? null
  const label = (item: (typeof teams.value)[number] | undefined): CoachRouteMapSideLabel =>
    item
      ? {
          teamShortName: item.shortName || item.name,
          teamName: item.name,
          tone: teams.value[1]?.id === item.id ? 'red' : 'blue',
        }
      : { teamShortName: '' }
  return {
    left: label(teams.value.find(item => item.id === own) ?? teams.value[0]),
    right: label(teams.value.find(item => item.id !== (own ?? teams.value[0]?.id))),
  }
})

/** Where the open team loses its points. */
const weak = computed<ZoneSpot[] | null>(() => {
  const [home, away] = teams.value
  const own = subject.value?.teamId
  if (view.value !== 'teams' || !home || !away || !analytics.value || !own) return null
  return sceneSpots(
    { ...analytics.value, action_events: setHits.value },
    { home, away },
    { side: own === home.id ? 'home' : 'away', rosterEntryId: null, show: 'weak' },
  )
})
/** A ball of the other team is not in the list of this one, so it plays by its rally. */
const foreign = ref<string | null>(null)
function playForeign(id: string) {
  if (view.value !== 'teams') return
  const hit = hits.value.find(item => item.id === id)
  if (!hit) return
  foreign.value = id
  playedId.value = id
  asked.value += 1
}

/* A hit plays next to the court. */
const playedId = ref<string | null>(null)
const played = computed(() => {
  const other = foreign.value === playedId.value && hits.value.find(hit => hit.id === foreign.value)
  return (
    (other ? toEvent(other) : shownEvents.value.find(event => event.id === playedId.value)) ??
    shownEvents.value[0] ??
    null
  )
})
const asked = ref(0)
const reviewing = ref(false)
function reviewFirstWave(active: boolean) {
  reviewing.value = active
  if (active) asked.value = 0
}
watch(view, () => {
  reviewing.value = false
})
function play(event: CoachPlayerActionEvent) {
  playedId.value = event.id
  focusedId.value = null
  asked.value += 1
}
const goesOn = useLocalStorage('vollyai-plays-on', true, { initOnMounted: true })
/** From hit to hit, not through the whole rally: that is what a coach wants to see of a player. */
const AFTER_S = 3.5
function step(by: 1 | -1) {
  const at = shownEvents.value.findIndex(event => event.id === played.value?.id)
  const next = shownEvents.value[at + by]
  if (next) play(next)
}

// The rally of a hit is only asked for when the hit is opened.
const focusedId = ref<string | null>(null)
/** The open hit is in the address as well: back closes it, and a link opens it. */
const openId = ref(typeof route.query.hit === 'string' ? route.query.hit : null)
const openHit = computed(() => {
  const hit = openId.value ? hits.value.find(item => item.id === openId.value) : undefined
  return hit ? toEvent(hit) : null
})
const rally = useRallyReplay(computed(() => openHit.value?.rallyId ?? null))
const rallyEvents = computed(() =>
  openHit.value
    ? hits.value
        .filter(hit => hit.rally_id === openHit.value?.rallyId)
        .map(toEvent)
        .toSorted((left, right) => Number(BigInt(left.anchorTimeUs) - BigInt(right.anchorTimeUs)))
    : [],
)
watch(
  () => route.query.hit,
  hit => (openId.value = typeof hit === 'string' ? hit : null),
)
const { path } = route
function open(event: CoachPlayerActionEvent) {
  const another = openId.value !== null
  openId.value = event.id
  focusedId.value = null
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
      set: String(hit.setNumber),
      view: 'unnamed',
      for: hit.id,
      ...(hit.trackId < 0 ? {} : { person: `${hit.analysisRunId}:${hit.trackId}` }),
    },
  })
}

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
      teamLabel: teamName(item.team_id) ?? '',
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

const list = useTemplateRef<HTMLElement>('list')
useKeptScroll(`${matchId.value}:players:list`, list)
const detail = useTemplateRef<HTMLElement>('detail')
useKeptScroll(`${matchId.value}:players:detail`, detail)
/** Whose place in the page was kept. */
const shownSubject = useState<string | null>(`players-shown:${matchId.value}`, () => null)
const subjectKey = computed(() => (subject.value ? `${view.value}:${subject.value.key}` : null))
watch([subjectKey, kind, setNumber], () => {
  foreign.value = playedId.value = focusedId.value = null
  asked.value = 0
})
/** Another player starts at the top, and is visible in the list: a link may name one far down. */
function settle() {
  if (!list.value) return
  // The page may still wait for the old one to leave; then the kept places come back first.
  if (!list.value.isConnected) {
    requestAnimationFrame(() => requestAnimationFrame(settle))
    return
  }
  if (detail.value && shownSubject.value !== subjectKey.value) detail.value.scrollTop = 0
  shownSubject.value = subjectKey.value
  list.value.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })
}
watch([list, subjectKey], () => {
  focusedId.value = null
  requestAnimationFrame(settle)
})
const listOpen = ref(false)
function openPlayer(id: string) {
  listOpen.value = false
  playerChoice.value = id
  view.value = 'players'
}
</script>

<template>
  <section class="players" :class="{ browsing: listOpen }">
    <h1 class="page-heading" tabindex="-1">球員</h1>
    <template v-if="analytics">
      <button
        class="list-toggle"
        type="button"
        :aria-expanded="listOpen"
        @click="listOpen = !listOpen"
      >
        {{ listOpen ? '回到球員資料' : '選擇球員' }} <ChevronRight :size="16" aria-hidden="true" />
      </button>
      <aside class="players__list" aria-label="球員名單">
        <header>
          <UiTabs
            v-if="setTabs.length > 1"
            v-model="setTab"
            fill
            :options="setTabs"
            as="filter"
            aria-label="看哪一局"
          />
        </header>
        <div ref="list" class="players__scroll">
          <template v-if="view !== 'unnamed'">
            <section v-for="item in teams" :key="item.id" :style="{ '--kit': kitOf(item.id) }">
              <h2>
                <button
                  type="button"
                  :aria-pressed="view === 'teams' && team?.id === item.id"
                  :class="{ 'is-active': view === 'teams' && team?.id === item.id }"
                  @click="((teamChoice = item.id), (view = 'teams'), (listOpen = false))"
                >
                  {{ item.name }}<small>全隊</small>
                </button>
                <span>得分</span>
              </h2>
              <PlayersPlayerRows
                :players="playersByTeam.get(item.id) ?? []"
                :tallies="tallies"
                :points="pointsOf"
                :selected-id="view === 'players' ? player?.roster_entry_id : null"
                @select="openPlayer"
              />
            </section>
            <button
              v-if="people.unnamed.length"
              type="button"
              class="players__unnamed"
              @click="view = 'unnamed'"
            >
              <span
                ><b>還不知道是誰</b><small>{{ known }}</small></span
              ><ChevronRight :size="18" aria-hidden="true" />
            </button>
            <UiState v-if="!analytics.players.length" title="還沒有球員名單" />
          </template>
          <template v-else>
            <button type="button" class="players__back" @click="view = 'players'">
              <ChevronLeft :size="18" aria-hidden="true" />球員名單
            </button>
            <div v-if="forHit" class="players__for">
              <UiButton variant="ghost" @click="leaveHit(true)">回到這一球</UiButton>
              <UiButton variant="ghost" @click="leaveHit(false)">看所有人</UiButton>
            </div>
            <details class="identity-help">
              <summary>背號怎麼配對？</summary>
              <p>
                系統從多個畫面讀球衣號碼，再比對隊伍與名單。部分發球會參考輪轉順序，以人工指定為優先。
              </p>
            </details>
            <UiTabs
              v-if="shownPeople.named.length"
              v-model="who"
              as="filter"
              variant="line"
              class="players__who"
              :options="whoTabs"
              aria-label="哪些人"
            />
            <section v-for="group in peopleByRally" :key="group.rallyId">
              <h2 class="players__rally">第 {{ group.ordinal }} 球</h2>
              <UiRow
                v-for="person in group.people"
                :key="person.key"
                button
                class="players__person"
                :title="
                  teamOfPlayer.get(person.rosterEntryId ?? '')?.name ??
                  (hitsLine(person.hits, labels) || '沒有擊球')
                "
                :number="teamOfPlayer.get(person.rosterEntryId ?? '')?.jersey_number"
                :sub="
                  [
                    teamName(person.teamId),
                    person.rosterEntryId ? hitsLine(person.hits, labels) : null,
                    person.hits[0] ? formatActionTime(person.hits[0].anchor_time_us) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                "
                :figure="person.hits.length || null"
                :active="selectedTrackKey === person.key"
                :edge="kitOf(person.teamId)"
                @click="((personChoice = person.key), (listOpen = false))"
              />
            </section>
            <UiSkeleton v-if="peopleComing" :count="8" row="61px" />
            <UiState v-else-if="!peopleByRally.length" title="每一球都有球員" />
          </template>
        </div>
      </aside>

      <div v-if="subject" ref="detail" class="players__detail">
        <header class="subject" :style="{ '--kit': kitOf(subject.teamId) }">
          <b v-if="subject.number !== null" class="subject__number">{{ subject.number }}</b>
          <div class="subject__name">
            <h2>{{ subject.name }}</h2>
            <p>
              {{ subject.note }} · {{ setNumber === null ? '全場' : `第 ${setNumber} 局` }}
              {{ subjectTally.total }} 次擊球
            </p>
          </div>
          <CoachHighlightExport
            v-if="events.length && !reviewing"
            class="subject__export"
            :match-id="matchId"
            :events="shownEvents"
            :winning-ids="kind === 'points' ? pointIds : undefined"
            :replays="exportClips"
            :subject-label="subject.number ? `#${subject.number} ${subject.name}` : subject.name"
            :filter-label="kindLabel"
            :loading="!coachMatch.data.value"
          />
        </header>

        <ScoutPlayer
          v-if="view === 'players' && player && coachMatch.data.value?.match"
          :match="coachMatch.data.value.match"
          :analytics="analytics"
          :player-id="player.roster_entry_id"
          :team-id="player.team_id"
          :set-number="setNumber"
          @reviewing="reviewFirstWave"
        />

        <CoachTrackIdentityEditor
          v-if="view === 'unnamed' && track"
          :key="trackKey(track)"
          class="players__assign"
          :track="track"
          :players="analytics?.players ?? []"
          :team-id="track.team_id ?? subject.teamId"
          :suggestion="suggestion"
          @changed="analyticsState.refresh"
        />

        <UiState
          v-if="!reviewing && !events.length"
          title="這裡沒有擊球"
          line="換一局，或看其他球員。"
        />
        <template v-else-if="!reviewing">
          <div class="figures" role="group" aria-label="看哪一種球">
            <button
              v-if="view === 'players'"
              type="button"
              :aria-pressed="kind === 'points'"
              @click="kind = 'points'"
            >
              <span>得分精華</span><b>{{ coachMatch.data.value ? pointIds.size : '—' }}</b>
            </button>
            <button type="button" :aria-pressed="kind === 'all'" @click="kind = 'all'">
              <span>全部觸球</span><b>{{ events.length }}</b>
            </button>
            <button
              v-for="item in kinds"
              :key="item.key"
              type="button"
              :aria-pressed="kind === item.key"
              @click="kind = item.key"
            >
              <span><i :style="{ background: hitVar(item.key) }" />{{ item.label }}</span
              ><b>{{ item.count }}</b
              ><small>{{ item.rate === null ? '次' : `成功 ${item.rate}%` }}</small>
            </button>
          </div>
          <UiState
            v-if="!shownEvents.length"
            :title="coachMatch.data.value ? '尚無得分精華' : '正在確認得分'"
          />
          <div v-else class="players__board">
            <CoachBallRouteMap
              class="players__court"
              :events="courtEvents"
              :label="kindLabel"
              :side-labels="sideLabels"
              :start-with="view === 'teams' ? 'landings' : 'routes'"
              :selected-event-id="focusedId ?? played?.id"
              :weak="weak"
              @select="play"
              @select-id="playForeign"
              @focus="focusedId = $event?.id ?? null"
            />
            <WatchRallyPlayer
              v-if="played && coachMatch.data.value"
              :key="`${subjectKey}:${setTab}:${kind}`"
              class="players__video"
              :match="coachMatch.data.value.match"
              :analytics="kind === 'points' && pointIds.has(played.id) ? analytics : null"
              :rally-id="played.rallyId"
              :at="Number(played.anchorTimeUs) / 1_000_000"
              :until="kind === 'points' ? null : Number(played.anchorTimeUs) / 1_000_000 + AFTER_S"
              :asked="asked"
              from="players"
              :focus="view === 'players' ? player?.roster_entry_id : null"
              @ended="goesOn && step(1)"
            >
              <template #bar>
                <UiIconButton label="上一球" @click="step(-1)"
                  ><SkipBack :size="19"
                /></UiIconButton>
                <UiIconButton label="下一球" @click="step(1)"
                  ><SkipForward :size="19"
                /></UiIconButton>
                <UiIconButton label="不是這個人？改球員" @click="open(played)"
                  ><UserRoundPen :size="19"
                /></UiIconButton>
              </template>
            </WatchRallyPlayer>
          </div>
          <PlayersHitList
            v-if="shownEvents.length"
            :key="subjectKey ?? ''"
            :events="shownEvents"
            :active-id="focusedId ?? played?.id ?? null"
            @select="play"
            @focus="focusedId = $event?.id ?? null"
          />
        </template>
      </div>
      <UiState v-else title="還沒有擊球紀錄" line="回合分析完成後會出現在這裡。" />
    </template>

    <UiState
      v-else-if="analyticsState.error.value"
      class="players__all"
      kind="error"
      title="球員讀不到"
      :line="analyticsState.error.value.message"
      :error="analyticsState.error.value"
      :retrying="analyticsState.pending.value"
      @retry="analyticsState.refresh"
    />
    <!-- The frame of the page is there from the start; only what is inside is on its way. -->
    <template v-else-if="analyticsState.pending.value">
      <button
        class="list-toggle"
        type="button"
        :aria-expanded="listOpen"
        @click="listOpen = !listOpen"
      >
        {{ listOpen ? '回到球員資料' : '選擇球員' }} <ChevronRight :size="16" aria-hidden="true" />
      </button>
      <aside class="players__list"><UiSkeleton :count="12" row="53px" /></aside>
      <div class="players__detail" aria-hidden="true">
        <div class="wait__subject"><UiSkeleton :count="1" row="64px" /></div>
        <UiSkeleton shape="panel" class="wait__court" />
      </div>
    </template>
    <UiState v-else class="players__all" title="找不到這場比賽" />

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
  height: 100%;
  display: grid;
  grid-template-columns: clamp(248px, 24vw, 320px) minmax(0, 1fr);
}
.players__all {
  grid-column: 1 / -1;
}
.players__list {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--line);
}
.players__list > header {
  flex: none;
  padding: var(--s2);
}
.players__scroll,
.players__detail {
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.players__scroll {
  flex: 1;
}
.players__scroll h2 {
  position: sticky;
  z-index: var(--z-sticky);
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0;
  padding-right: var(--s4);
  border-bottom: 2px solid var(--kit);
  background: var(--bg);
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.players__scroll h2 > span {
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.players__scroll h2 button {
  min-height: var(--tap);
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--s2);
  padding: 0 var(--s4);
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.players__scroll h2 small {
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.players__scroll h2:has(.is-active) {
  background: var(--surface-2);
}
.players__scroll .players__rally {
  padding: 6px var(--s4);
  border-bottom: 1px solid var(--line);
  color: var(--text-2);
  font-size: var(--text-sm);
}
.players__unnamed,
.players__back {
  width: 100%;
  min-height: 60px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  padding: 0 var(--s4);
  border: 0;
  border-top: 1px solid var(--line);
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.players__back {
  min-height: var(--tap);
  justify-content: flex-start;
  border-top: 0;
  border-bottom: 1px solid var(--line);
}
.players__unnamed span {
  display: grid;
}
.players__unnamed b {
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.players__unnamed small {
  color: var(--text-2);
  font-size: var(--text-sm);
}
@media (hover: hover) {
  .players__unnamed:hover,
  .players__back:hover,
  .players__scroll h2 button:hover {
    background: #ffffff0d;
  }
}
.players__for {
  display: flex;
  justify-content: space-between;
  border-bottom: 1px solid var(--line);
}
.identity-help {
  margin: var(--s3) var(--s4);
  color: var(--text-2);
  font-size: var(--text-sm);
}
.identity-help summary {
  cursor: pointer;
}
.players__who {
  border-bottom: 1px solid var(--line);
}
.players__person {
  min-height: 56px;
  /* A whole match can have hundreds of rows; the ones out of sight cost nothing. */
  content-visibility: auto;
  contain-intrinsic-size: auto 56px;
}

.players__detail {
  container-type: inline-size;
  padding: 0 var(--s5) var(--s6);
}
.subject {
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s4) 0;
}
.subject__number {
  flex: none;
  padding-left: var(--s3);
  border-left: 3px solid var(--kit);
  font-family: var(--figures);
  font-size: var(--text-3xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.15;
}
.subject__name {
  min-width: 0;
  flex: 1;
}
.subject__name:first-child {
  padding-left: var(--s3);
  border-left: 3px solid var(--kit);
}
.subject__name h2 {
  overflow: clip visible;
  margin: 0;
  font-size: var(--text-xl);
  font-weight: var(--weight-strong);
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subject__name p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.subject__export {
  flex: none;
}
.players__assign {
  margin-bottom: var(--s4);
}
/* What the player did, and at the same time the filter for the court, the video and the list. */
.figures {
  display: flex;
  border-block: 1px solid var(--line);
  overflow: auto hidden;
}
.figures button {
  position: relative;
  min-width: 92px;
  display: grid;
  align-content: start;
  flex: 1;
  gap: 2px;
  justify-items: start;
  padding: var(--s2) var(--s3) var(--s3);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.figures button + button {
  border-left: 1px solid var(--line);
}
.figures span {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-2);
  font-size: var(--text-md);
  white-space: nowrap;
}
.figures i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.figures b {
  font-family: var(--figures);
  font-size: var(--text-2xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.1;
}
.figures small {
  color: var(--text-2);
  font-size: var(--text-sm);
  white-space: nowrap;
}
.figures button[aria-pressed='true'] {
  background: var(--surface);
}
.figures button[aria-pressed='true']::after {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 2px;
  background: var(--text);
  content: '';
}
@media (hover: hover) {
  .figures button:hover:not([aria-pressed='true']) {
    background: #ffffff0a;
  }
}
.figures button:focus-visible {
  outline-offset: -2px;
}
.players__board {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s4);
  margin: var(--s4) 0 var(--s5);
}
/* As high as its picture, with the line and the buttons below it. */
.players__video {
  --wide: calc(50cqw - var(--s4) / 2);
  height: calc(var(--wide) * 0.5625 + 116px);
  align-self: start;
}
.wait__subject {
  padding: var(--s4) 0;
}
.wait__court {
  aspect-ratio: 2.4;
}
@media (max-width: 1000px) {
  .players__detail {
    padding-inline: var(--s4);
  }
}
@media (max-width: 860px) {
  .players__board {
    grid-template-columns: minmax(0, 1fr);
  }
  .players__video {
    --wide: 100cqw;
  }
}
/* A low window: the court and the video come up into sight. */
@media (max-height: 640px) {
  .subject {
    padding: var(--s2) 0;
  }
  .figures button {
    padding-block: 6px;
  }
  .players__board {
    margin-top: var(--s3);
  }
}
.list-toggle {
  display: none;
}
@media (max-width: 760px) {
  .players {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .list-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font: inherit;
    color: var(--text);
    background: var(--surface);
    border: 0;
    padding: 10px var(--s4);
    min-height: 44px;
  }
  .players:not(.browsing):has(.players__detail) .players__list,
  .players.browsing .players__detail {
    display: none;
  }
  .players__detail {
    min-width: 0;
    padding-inline: 12px;
  }
  .subject {
    gap: 10px;
    flex-wrap: wrap;
  }
  .subject__name {
    min-width: min(180px, 65%);
  }
  .subject__name p {
    font-size: var(--text-sm);
  }
  .subject__number {
    font-size: var(--text-xl);
  }
  .players__board {
    min-width: 0;
  }
  .players__video {
    --wide: 100cqw;
  }
}
</style>
