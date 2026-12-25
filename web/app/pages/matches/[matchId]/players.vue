<script setup lang="ts">
import type { CoachRouteMapSideLabel } from '~/components/CoachBallRouteMap.vue'
import { ROSTER_POSITION_OPTIONS } from '~/lib/rosterPositions'
import { provideIdentityAssignmentService } from '~/composables/useIdentityAssignmentService'
import { formatActionTime, type CoachPlayerActionEvent } from '~/utils/coachPlayerActions'
import { hitVar } from '~/utils/hitColors'
import {
  byRally,
  EMPTY_TALLY,
  hitKindLabel,
  hitKindOrder,
  hitLabels,
  hitsLine,
  hitsOfTrack,
  knownHitsLine,
  shareOf,
  tallyByPlayer,
  tallyHits,
  toPlayerActionEvent,
  trackedPeople,
  trackKey,
  type MatchHit,
} from '~/utils/playerBoard'

const route = useRoute()
const router = useRouter()
provideIdentityAssignmentService()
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

// What the coach chose. Nothing chosen: the newest set and the first player of the home team.
const setChoice = useMatchChoice('set', value => /^\d+$/.test(value))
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
const action = computed({
  get: () => actionChoice.value ?? 'all',
  set: value => (actionChoice.value = value === 'all' ? null : value),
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
/**
 * The newest set when the page was opened, from the server and not from the copy on the device. A
 * set that starts later must not take the page away from somebody who reads.
 */
const firstSet = ref<number | null>(null)
const seenSets = reactive(new Set<number>())
const present = usePresentAnswer(analyticsState.lastUpdatedAt)
watch(
  [setNumbers, present],
  ([numbers, now]) => {
    if (!now || firstSet.value !== null || !numbers.length) return
    firstSet.value = numbers.at(-1)!
    for (const number of numbers) seenSets.add(number)
  },
  { immediate: true },
)
const setNumber = computed(
  () =>
    [Number(setChoice.value), firstSet.value].find(
      number => number !== null && setNumbers.value.includes(number),
    ) ??
    setNumbers.value.at(-1) ??
    null,
)
watch(setNumber, number => number !== null && firstSet.value !== null && seenSets.add(number))
/** Matches from before sets were recorded hold everything in one. */
const withoutSets = computed(() => {
  const [only] = analytics.value?.sets ?? []
  return (
    setNumbers.value.length === 1 &&
    Boolean(only) &&
    Object.values(only!.team_points).some(points => points > 50)
  )
})
const setTabs = computed(() =>
  setNumbers.value.map(number => {
    const points = analytics.value?.sets.find(set => set.set_number === number)?.team_points
    const [home, away] = teams.value
    return {
      value: String(number),
      label: withoutSets.value ? '全場' : `第 ${number} 局`,
      ...(points && home && away && !withoutSets.value
        ? { count: `${points[home.id] ?? 0}:${points[away.id] ?? 0}` }
        : {}),
      // Came while the page was open and was not looked at yet.
      ...(firstSet.value !== null && !seenSets.has(number) ? { dot: 'var(--next)' } : {}),
    }
  }),
)
const setTab = computed({
  get: () => String(setNumber.value ?? ''),
  set: value => (setChoice.value = value),
})

// Counted once per set, not once per row.
const setHits = computed(() => hits.value.filter(hit => hit.set_number === setNumber.value))
const tallies = computed(() => tallyByPlayer(setHits.value))
const setTracks = computed(() =>
  (analytics.value?.tracks ?? []).filter(track => track.set_number === setNumber.value),
)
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
const views = computed(() => [
  { value: 'players', label: '球員' },
  { value: 'unnamed', label: '未指定', count: people.value.unnamed.length },
  { value: 'teams', label: '隊伍' },
])

const playersByTeam = computed(
  () =>
    new Map(
      teams.value.map(team => [
        team.id,
        (analytics.value?.players ?? [])
          .filter(player => player.team_id === team.id)
          .toSorted(
            (left, right) =>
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
      note: [teamName(teamId), `第 ${track.value.rally_ordinal} 回合`].filter(Boolean).join(' · '),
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
/** Of the hits that somebody is known for, or a player would seem to have done less than they did. */
const share = computed(() =>
  shareOf(
    subjectTally.value.total,
    setHits.value.filter(hit => (view.value === 'teams' ? hitTeam(hit) : hit.roster_entry_id))
      .length,
  ),
)
const known = computed(() => knownHitsLine(setHits.value))

const events = computed(() =>
  (subject.value?.hits ?? [])
    .map(toEvent)
    .toSorted(
      (left, right) =>
        left.rallyOrdinal - right.rallyOrdinal ||
        Number(BigInt(left.anchorTimeUs) - BigInt(right.anchorTimeUs)),
    ),
)
const kinds = computed(() => {
  return Object.entries(subjectTally.value.counts)
    .map(([key, count]) => ({ key, label: hitKindLabel(key), count }))
    .toSorted((left, right) => hitKindOrder(left.key) - hitKindOrder(right.key))
})
const kindTabs = computed(() => [
  { value: 'all', label: '全部', count: events.value.length },
  ...kinds.value.map(kind => ({
    value: kind.key,
    label: kind.label,
    count: kind.count,
    dot: hitVar(kind.key),
  })),
])
/** A kind this player never played counts as "all", but is remembered for the next player. */
const kind = computed({
  get: () => (kinds.value.some(item => item.key === action.value) ? action.value : 'all'),
  set: value => (action.value = value),
})
const kindLabel = computed(
  () => kinds.value.find(item => item.key === kind.value)?.label ?? '全部球種',
)
const shownEvents = computed(() =>
  kind.value === 'all'
    ? events.value
    : events.value.filter(event => event.actionKey === kind.value),
)
const outcome = computed(() => {
  const won = shownEvents.value.filter(event => event.outcome === 'won').length
  const lost = shownEvents.value.filter(event => event.outcome === 'lost').length
  return {
    won,
    lost,
    unknown: shownEvents.value.length - won - lost,
    rate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
  }
})

/** Teams change ends between sets, so the side comes from the hits of this set. */
const sideLabels = computed<{ left: CoachRouteMapSideLabel; right: CoachRouteMapSideLabel }>(() => {
  const [home, away] = teams.value
  let homeOnLeft = 0
  for (const hit of setHits.value) {
    const teamId = hitTeam(hit)
    if (!home || !teamId || (hit.court_side !== 'left' && hit.court_side !== 'right')) continue
    homeOnLeft += (teamId === home.id) === (hit.court_side === 'left') ? 1 : -1
  }
  const label = (
    item: typeof home,
    tone: 'blue' | 'red',
    fallback: string,
  ): CoachRouteMapSideLabel =>
    item && homeOnLeft !== 0
      ? { teamShortName: item.shortName || item.name, teamName: item.name, tone }
      : { teamShortName: fallback }
  return homeOnLeft >= 0
    ? { left: label(home, 'blue', '左側'), right: label(away, 'red', '右側') }
    : { left: label(away, 'red', '左側'), right: label(home, 'blue', '右側') }
})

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
function openPlayer(id: string) {
  playerChoice.value = id
  view.value = 'players'
}
</script>

<template>
  <section class="players">
    <h1 class="page-heading" tabindex="-1">球員</h1>
    <template v-if="analytics">
      <div class="players__sets">
        <UiTabs
          v-if="setTabs.length"
          v-model="setTab"
          variant="line"
          :options="setTabs"
          aria-label="局數"
        />
        <p v-if="known" class="players__known">{{ known }}</p>
      </div>
      <aside class="players__list" aria-label="球員名單">
        <UiTabs v-model="view" fill :options="views" aria-label="名單" class="players__views" />
        <div ref="list" class="players__scroll">
          <template v-if="view === 'players'">
            <section v-for="item in teams" :key="item.id">
              <h2 :style="{ '--kit': kitOf(item.id) }">
                <span>{{ item.name }}</span
                ><small>擊球</small>
              </h2>
              <PlayersPlayerRows
                :players="playersByTeam.get(item.id) ?? []"
                :tallies="tallies"
                :selected-id="player?.roster_entry_id"
                :edge="kitOf(item.id)"
                @select="playerChoice = $event"
              />
            </section>
            <UiState v-if="!analytics.players.length" title="還沒有球員名單" />
          </template>
          <template v-else-if="view === 'unnamed'">
            <div v-if="forHit" class="players__for">
              <UiButton variant="ghost" @click="leaveHit(true)">回到這一球</UiButton>
              <UiButton variant="ghost" @click="leaveHit(false)">看整局的人</UiButton>
            </div>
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
              <h2 class="players__rally">第 {{ group.ordinal }} 回合</h2>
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
                @click="personChoice = person.key"
              />
            </section>
            <UiSkeleton v-if="peopleComing" :count="8" row="61px" />
            <UiState v-else-if="!peopleByRally.length" title="這一局的球都有球員" />
          </template>
          <template v-else>
            <UiRow
              v-for="item in teams"
              :key="item.id"
              button
              class="players__person"
              :title="item.name"
              :sub="`${playersByTeam.get(item.id)?.length ?? 0} 名球員`"
              :figure="setHits.filter(hit => hitTeam(hit) === item.id).length"
              :active="team?.id === item.id"
              :edge="kitOf(item.id)"
              @click="teamChoice = item.id"
            />
          </template>
        </div>
      </aside>

      <div v-if="subject" ref="detail" class="players__detail">
        <header class="subject" :style="{ '--kit': kitOf(subject.teamId) }">
          <b v-if="subject.number !== null" class="subject__number">{{ subject.number }}</b>
          <div class="subject__name">
            <p>{{ subject.note }}</p>
            <h2>{{ subject.name }}</h2>
          </div>
          <dl>
            <div>
              <dt>擊球</dt>
              <dd>{{ subjectTally.total }}</dd>
            </div>
            <div v-if="view !== 'unnamed'">
              <dt>佔全場</dt>
              <dd>{{ share }}</dd>
            </div>
            <div v-if="view !== 'unnamed'">
              <dt>回合</dt>
              <dd>{{ subjectTally.rallies }}</dd>
            </div>
          </dl>
        </header>

        <CoachTrackIdentityEditor
          v-if="view === 'unnamed' && track"
          :key="trackKey(track)"
          class="players__assign"
          :match-id="matchId"
          :analysis-run-id="track.analysis_run_id"
          :track-id="track.track_id"
          :team-id="track.team_id ?? subject.teamId"
          :suggestion="suggestion"
          @changed="analyticsState.refresh"
        />

        <UiState
          v-if="!events.length"
          title="這一局沒有擊球"
          :line="setNumbers.length > 1 ? '換一局，或看其他球員。' : undefined"
        />
        <template v-else>
          <UiTabs
            v-model="kind"
            class="players__kinds"
            variant="line"
            as="filter"
            :options="kindTabs"
            aria-label="球種"
          />
          <div class="players__board">
            <CoachBallRouteMap
              :events="shownEvents"
              :label="kindLabel"
              :side-labels="sideLabels"
              :start-with="view === 'teams' ? 'landings' : 'routes'"
              :selected-event-id="focusedId ?? openId"
              @select="open"
              @focus="focusedId = $event?.id ?? null"
            />
            <aside class="result" aria-label="結果">
              <p>成功率</p>
              <strong
                >{{ outcome.rate ?? '–' }}<small v-if="outcome.rate !== null">%</small></strong
              >
              <ul>
                <li>
                  <i class="mark mark--won" />成功<b>{{ outcome.won }}</b>
                </li>
                <li>
                  <i class="mark mark--lost" />失敗<b>{{ outcome.lost }}</b>
                </li>
                <li>
                  <i class="mark mark--unknown" />未判定<b>{{ outcome.unknown }}</b>
                </li>
              </ul>
              <CoachHighlightExport
                :match-id="matchId"
                :events="shownEvents"
                :replays="exportClips"
                :subject-label="
                  subject.number ? `#${subject.number} ${subject.name}` : subject.name
                "
                :filter-label="kindLabel"
                :loading="!coachMatch.data.value"
              />
            </aside>
          </div>
          <section v-if="view === 'teams'" class="players__team">
            <h2>球員</h2>
            <PlayersPlayerRows
              :players="
                (playersByTeam.get(subject.key) ?? []).toSorted(
                  (a, b) =>
                    (tallies.get(b.roster_entry_id) ?? EMPTY_TALLY).total -
                    (tallies.get(a.roster_entry_id) ?? EMPTY_TALLY).total,
                )
              "
              :tallies="tallies"
              @select="openPlayer"
            />
          </section>
          <!-- New rows for another person, or a dialog that closes would scroll back to its row. -->
          <PlayersHitList
            :key="subjectKey ?? ''"
            :events="shownEvents"
            :active-id="focusedId ?? openId"
            @select="open"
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
      <div class="players__sets" />
      <aside class="players__list">
        <div class="players__views"><UiSkeleton shape="panel" class="wait__tabs" /></div>
        <UiSkeleton :count="10" row="61px" />
      </aside>
      <div class="players__detail" aria-hidden="true">
        <div class="wait__subject"><UiSkeleton :count="1" row="64px" /></div>
        <div class="players__board">
          <UiSkeleton shape="panel" class="wait__court" />
          <UiSkeleton :count="4" row="44px" />
        </div>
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
  /* The row of sets is as high as the filters of the rallies page. */
  grid-template-rows: calc(var(--tap-lg) + 1px) minmax(0, 1fr);
  grid-template-columns: clamp(268px, 26vw, 330px) minmax(0, 1fr);
}
.players__all {
  grid-area: 1 / 1 / -1 / -1;
}
.players__sets {
  grid-column: 1 / -1;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--s4);
  padding: 0 var(--s2);
  border-bottom: 1px solid var(--line);
}
.players__known {
  align-self: center;
  margin: 0;
  padding-right: var(--s3);
  color: var(--text-2);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.players__list {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--line);
}
.players__views {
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
  align-items: baseline;
  justify-content: space-between;
  margin: 0;
  padding: var(--s2) var(--s3) var(--s2) var(--s4);
  border-bottom: 2px solid var(--kit);
  background: var(--bg);
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
  line-height: 1.4;
}
.players__scroll h2 small {
  color: var(--text-2);
  font-size: var(--text-xs);
  font-weight: var(--weight);
}
.players__scroll .players__rally {
  padding-block: 6px;
  border-bottom: 1px solid var(--line);
  color: var(--text-2);
  font-size: var(--text-sm);
}
.players__for {
  display: flex;
  justify-content: space-between;
  border-bottom: 1px solid var(--line);
}
.players__who {
  border-bottom: 1px solid var(--line);
}
.players__person {
  min-height: 60px;
  border-bottom: 1px solid var(--line);
  /* A whole set can have a hundred rows; the ones out of sight cost nothing. */
  content-visibility: auto;
  contain-intrinsic-size: auto 60px;
}

.players__detail {
  padding: 0 var(--s5) var(--s6);
}
.subject {
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s4) 0 var(--s3);
}
.subject__number {
  flex: none;
  padding-left: var(--s3);
  border-left: 4px solid var(--kit);
  font-family: var(--figures);
  font-size: var(--text-score);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.1;
}
.subject__name {
  min-width: 0;
  flex: 1;
}
.subject__name:first-child {
  padding-left: var(--s3);
  border-left: 4px solid var(--kit);
}
.subject__name p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
  line-height: 1.4;
}
.subject__name h2 {
  overflow: clip visible;
  margin: 0;
  font-size: var(--text-2xl);
  font-weight: var(--weight-strong);
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subject dl {
  flex: none;
  display: flex;
  margin: 0;
}
.subject dl div {
  min-width: 72px;
  padding: 0 var(--s4);
  text-align: right;
}
.subject dl div:last-child {
  padding-right: 0;
}
.subject dl div + div {
  border-left: 1px solid var(--line);
}
.subject dt {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.subject dd {
  margin: 2px 0 0;
  font-family: var(--figures);
  font-size: var(--text-2xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.2;
}
.players__assign {
  margin-bottom: var(--s4);
}
.players__kinds {
  margin: 0 calc(-1 * var(--s3));
}
.players__board {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 208px;
  gap: var(--s5);
  margin: var(--s3) 0 var(--s5);
}
.result {
  display: flex;
  flex-direction: column;
}
.result > p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.result > strong {
  font-family: var(--figures);
  font-size: var(--text-score);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.15;
}
.result > strong small {
  margin-left: 2px;
  color: var(--text-2);
  font-size: var(--text-xl);
}
.result ul {
  margin: var(--s2) 0 var(--s4);
  padding: 0;
  list-style: none;
}
.result li {
  min-height: 40px;
  display: flex;
  align-items: center;
  gap: 10px;
  border-top: 1px solid var(--line);
  font-size: var(--text-md);
}
.result li b {
  margin-left: auto;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
}
.result > :last-child {
  margin-top: auto;
}
/* The same marks as at the end of a route. */
.mark {
  position: relative;
  width: 11px;
  height: 11px;
  box-sizing: border-box;
  flex: none;
  border: 2px solid var(--text);
  border-radius: 50%;
}
.mark--won {
  background: var(--text);
}
.mark--lost {
  border: 0;
}
.mark--lost::before,
.mark--lost::after {
  position: absolute;
  top: 4.5px;
  left: -1px;
  width: 13px;
  height: 2px;
  background: var(--text);
  content: '';
  transform: rotate(45deg);
}
.mark--lost::after {
  transform: rotate(-45deg);
}
.players__team {
  margin-bottom: var(--s5);
}
.players__team h2 {
  margin: 0;
  padding-bottom: var(--s2);
  border-bottom: 1px solid var(--line);
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.players__team :deep(.player-rows) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: var(--s5);
}

.wait__tabs {
  height: 50px;
  min-height: 0;
}
.wait__subject {
  padding: var(--s4) 0;
}
.wait__court {
  aspect-ratio: 1.45;
}
@media (max-width: 1000px) {
  .players {
    grid-template-columns: 236px minmax(0, 1fr);
  }
  .players__detail {
    padding-inline: var(--s4);
  }
  .players__board {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
