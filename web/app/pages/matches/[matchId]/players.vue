<script setup lang="ts">
import { ChevronRight, CircleAlert, UserRoundSearch } from 'lucide-vue-next'
import { rosterPositionLabel } from '~/lib/rosterPositions'
import type { RosterPosition } from '~/lib/coreDomain'
import {
  actionColor,
  actionDisplayLabel,
  formatActionTime,
  summarizeCoachActionRoutes,
  type CoachPlayerActionEvent,
} from '~/utils/coachPlayerActions'
import type { CoachRouteMapSideLabel } from '~/components/CoachBallRouteMap.vue'
import { playerContactShare, teamTracks } from '~/utils/coachPresentation'
import { provideIdentityAssignmentService } from '~/composables/useIdentityAssignmentService'

type ViewMode = 'players' | 'tracks' | 'teams'
type TeamTone = 'blue' | 'red'

const route = useRoute()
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
const viewMode = ref<ViewMode>('players')
const viewTabs = [
  { value: 'players', label: '球員' },
  { value: 'tracks', label: '未指定' },
  { value: 'teams', label: '隊伍' },
] as const
const selectedPlayerId = ref<string | null>(null)
const selectedTrackKey = ref<string | null>(null)
const selectedTeamId = ref<string | null>(null)
const selectedSetNumber = ref<number | null>(null)
const selectedActionKey = ref('all')
const selectedActionEvent = shallowRef<CoachPlayerActionEvent | null>(null)
const focusedActionEvent = shallowRef<CoachPlayerActionEvent | null>(null)
const actionActorOverrides = shallowRef(new Map<string, string | null>())
const actorCorrectionPending = ref(false)
const actorCorrectionError = ref<string | null>(null)
const detailScrollArea = ref<{ $el?: HTMLElement } | null>(null)
const detailOverviewSentinel = ref<HTMLElement | null>(null)
const detailOverviewStuck = ref(false)

watchEffect(onCleanup => {
  if (!import.meta.client) return

  const scrollAreaRoot = detailScrollArea.value?.$el
  const sentinel = detailOverviewSentinel.value
  const viewport = scrollAreaRoot?.querySelector<HTMLElement>('.scroll-area__viewport')
  if (!viewport || !sentinel) return

  const observer = new IntersectionObserver(
    ([entry]) => {
      const stuck = !entry?.isIntersecting
      if (detailOverviewStuck.value !== stuck) detailOverviewStuck.value = stuck
    },
    { root: viewport, threshold: 0.01 },
  )
  observer.observe(sentinel)
  onCleanup(() => observer.disconnect())
})

/** Without a roster, or before anybody is named, the team view is the one that has something. */
let startViewChosen = false
watch(
  analytics,
  value => {
    if (startViewChosen || !value) return
    startViewChosen = true
    const named = value.players.some(player => player.contact_count > 0)
    if (!named && value.action_events?.length) viewMode.value = 'teams'
  },
  { immediate: true },
)

/** Who a track is: the player, else the team it plays for. */
function trackIdentityLabel(track: { roster_entry_id: string | null; team_id?: string | null }) {
  const player = analytics.value?.players.find(
    item => item.roster_entry_id === track.roster_entry_id,
  )
  if (player) return player.name
  const team = analytics.value?.teams.find(item => item.id === track.team_id)
  return team ? `${team.shortName || team.name} 球員` : '未認出'
}

const orderedPlayers = computed(() =>
  (analytics.value?.teams ?? []).flatMap(team => playersForTeam(team.id)),
)
const availableSetNumbers = computed(() => {
  const values = new Set<number>()
  for (const set of analytics.value?.sets ?? []) values.add(set.set_number)
  for (const rally of analytics.value?.rallies ?? []) values.add(rally.set_number)
  for (const event of analytics.value?.action_events ?? []) values.add(event.set_number)
  return [...values].sort((left, right) => left - right)
})
const selectedSet = computed(
  () => analytics.value?.sets.find(set => set.set_number === selectedSetNumber.value) ?? null,
)
const legacyUnpartitionedSet = computed(() => {
  if (availableSetNumbers.value.length !== 1 || !selectedSet.value || !analytics.value) return false
  return analytics.value.teams.some(team => (selectedSet.value?.team_points[team.id] ?? 0) > 50)
})
const setScopedCanonicalEvents = computed(() =>
  (analytics.value?.action_events ?? []).filter(
    event => selectedSetNumber.value === null || event.set_number === selectedSetNumber.value,
  ),
)

const selectedPlayer = computed(
  () =>
    analytics.value?.players.find(player => player.roster_entry_id === selectedPlayerId.value) ??
    orderedPlayers.value[0] ??
    null,
)
const selectedPlayerTeam = computed(
  () => analytics.value?.teams.find(team => team.id === selectedPlayer.value?.team_id) ?? null,
)
const selectedTeam = computed(
  () =>
    analytics.value?.teams.find(team => team.id === selectedTeamId.value) ??
    analytics.value?.teams[0] ??
    null,
)
const selectedTeamPlayers = computed(
  () => analytics.value?.players.filter(player => player.team_id === selectedTeam.value?.id) ?? [],
)
const selectedTeamTracks = computed(() =>
  analytics.value && selectedTeam.value
    ? teamTracks(analytics.value, selectedTeam.value.id).filter(
        track => selectedSetNumber.value === null || track.set_number === selectedSetNumber.value,
      )
    : [],
)
const selectedTeamSetEvents = computed(() => {
  if (!selectedTeam.value || !analytics.value) return []
  const rosterIds = new Set(
    analytics.value.players
      .filter(player => player.team_id === selectedTeam.value?.id)
      .map(player => player.roster_entry_id),
  )
  return setScopedCanonicalEvents.value.filter(
    event =>
      event.team_id === selectedTeam.value?.id ||
      (event.team_id === null &&
        event.roster_entry_id !== null &&
        rosterIds.has(event.roster_entry_id)),
  )
})
const selectedTeamSetOutcome = computed(() => ({
  wins: selectedTeamSetEvents.value.filter(event => event.outcome === 'won').length,
  losses: selectedTeamSetEvents.value.filter(event => event.outcome === 'lost').length,
  unknown: selectedTeamSetEvents.value.filter(event => event.outcome === 'unknown').length,
}))
const selectedTeamWinRate = computed(() => {
  const outcome = selectedTeamSetOutcome.value
  const sampleCount = outcome.wins + outcome.losses + outcome.unknown
  return sampleCount ? outcome.wins / sampleCount : null
})
const selectedShare = computed(() => {
  if (!selectedPlayer.value) return 0
  const identifiedEvents = setScopedCanonicalEvents.value.filter(
    event => event.roster_entry_id !== null,
  )
  if (!identifiedEvents.length)
    return analytics.value
      ? playerContactShare(analytics.value, selectedPlayer.value.roster_entry_id)
      : 0
  return (
    identifiedEvents.filter(
      event => event.roster_entry_id === selectedPlayer.value?.roster_entry_id,
    ).length / identifiedEvents.length
  )
})
const identityCoverage = computed(() => analytics.value?.metrics.identity_coverage?.value ?? 0)
const recognizedSetEventCount = computed(
  () => setScopedCanonicalEvents.value.filter(event => event.roster_entry_id !== null).length,
)
const localTracks = computed(() =>
  (analytics.value?.tracks ?? [])
    .filter(
      track => selectedSetNumber.value === null || track.set_number === selectedSetNumber.value,
    )
    .sort(
      (left, right) =>
        Number(Boolean(left.roster_entry_id)) - Number(Boolean(right.roster_entry_id)) ||
        right.set_number - left.set_number ||
        right.rally_ordinal - left.rally_ordinal ||
        left.track_id - right.track_id,
    ),
)
const selectedLocalTrack = computed(
  () =>
    localTracks.value.find(track => trackKey(track) === selectedTrackKey.value) ??
    localTracks.value[0] ??
    null,
)
const selectedMappedPlayer = computed(
  () =>
    analytics.value?.players.find(
      player => player.roster_entry_id === selectedLocalTrack.value?.roster_entry_id,
    ) ?? null,
)
const selectedTracks = computed(() => {
  if (viewMode.value === 'players')
    return (
      analytics.value?.tracks.filter(
        track =>
          track.roster_entry_id === selectedPlayer.value?.roster_entry_id &&
          (selectedSetNumber.value === null || track.set_number === selectedSetNumber.value),
      ) ?? []
    )
  if (viewMode.value === 'teams') return selectedTeamTracks.value
  return selectedLocalTrack.value ? [selectedLocalTrack.value] : []
})
const selectedEventRosterEntryIds = computed(() => {
  if (viewMode.value === 'players')
    return selectedPlayer.value ? [selectedPlayer.value.roster_entry_id] : []
  if (viewMode.value === 'teams')
    return selectedTeam.value ? selectedTeamPlayers.value.map(player => player.roster_entry_id) : []
  return []
})
const selectedEventTeamIds = computed(() =>
  viewMode.value === 'teams' && selectedTeam.value ? [selectedTeam.value.id] : [],
)
const eventState = useCoachTrackEvents(
  selectedTracks,
  setScopedCanonicalEvents,
  selectedEventRosterEntryIds,
  selectedEventTeamIds,
)
const selectedAnalysisReviewRunId = computed(() => {
  const id = selectedActionEvent.value?.analysisRunId ?? null
  return id && id !== 'human-ball-event' ? id : null
})
const selectedAnalysisReview = useAnalysisReview(selectedAnalysisReviewRunId)
const selectedReplay = computed(() =>
  selectedLocalTrack.value
    ? (eventState.replays.get(selectedLocalTrack.value.rally_id) ?? null)
    : null,
)
const selectedLocalTeamId = computed(() => {
  const track = selectedLocalTrack.value
  const replay = selectedReplay.value
  if (!track || !replay) return null
  return track.court_side === 'left'
    ? replay.rally.left_team.id
    : track.court_side === 'right'
      ? replay.rally.right_team.id
      : null
})
const selectedSubjectTeamId = computed(() => {
  if (viewMode.value === 'players') return selectedPlayerTeam.value?.id ?? null
  if (viewMode.value === 'teams') return selectedTeam.value?.id ?? null
  return selectedMappedPlayer.value?.team_id ?? selectedLocalTrack.value?.team_id ?? null
})
const routeMapSubjectSide = computed<'left' | 'right' | null>(() => {
  const activeEvent = focusedActionEvent.value ?? selectedActionEvent.value
  if (activeEvent?.courtSide) return activeEvent.courtSide

  const selectedSides = new Set(
    selectedTracks.value
      .map(track => (typeof track.court_side === 'string' ? track.court_side.toLowerCase() : null))
      .filter((side): side is 'left' | 'right' => side === 'left' || side === 'right'),
  )
  return selectedSides.size === 1 ? [...selectedSides][0]! : null
})
const selectedOverviewTeamId = computed(() =>
  viewMode.value === 'players'
    ? selectedPlayerTeam.value?.id
    : viewMode.value === 'teams'
      ? selectedTeam.value?.id
      : selectedSubjectTeamId.value,
)
const routeMapSubjectRole = computed<'player' | 'team' | null>(() => {
  if (viewMode.value === 'teams') return 'team'
  if (viewMode.value === 'players' || selectedMappedPlayer.value) return 'player'
  return null
})
const routeMapSideLabels = computed<{
  left: CoachRouteMapSideLabel
  right: CoachRouteMapSideLabel
}>(() => {
  const focusEvent = focusedActionEvent.value ?? selectedActionEvent.value
  const fallbackEvent = [...eventState.events.value]
    .reverse()
    .find(event => Boolean(eventState.replays.get(event.rallyId)))
  const replay =
    eventState.replays.get(focusEvent?.rallyId ?? '') ??
    eventState.replays.get(fallbackEvent?.rallyId ?? '') ??
    null
  const teamById = new Map((analytics.value?.teams ?? []).map(team => [team.id, team]))
  const teamIdBySide = new Map<'left' | 'right', string>()

  // Canonical action events carry the authoritative team-to-side projection.
  // Use it immediately so the map is labelled before an optional replay query
  // resolves, then let the replay below replace it with the exact rally view.
  const canonicalEvents = [...(analytics.value?.action_events ?? [])]
    .filter(
      event => selectedSetNumber.value === null || event.set_number === selectedSetNumber.value,
    )
    .sort((left, right) => {
      const leftAnchor = /^\d+$/.test(left.anchor_time_us) ? BigInt(left.anchor_time_us) : null
      const rightAnchor = /^\d+$/.test(right.anchor_time_us) ? BigInt(right.anchor_time_us) : null
      if (leftAnchor !== null && rightAnchor !== null) {
        if (leftAnchor !== rightAnchor) return leftAnchor > rightAnchor ? -1 : 1
      } else if (leftAnchor !== null) return -1
      else if (rightAnchor !== null) return 1
      return right.rally_ordinal - left.rally_ordinal
    })
  for (const event of canonicalEvents) {
    const side =
      event.court_side === 'left' || event.court_side === 'right' ? event.court_side : null
    if (side && event.team_id && !teamIdBySide.has(side)) teamIdBySide.set(side, event.team_id)
  }

  for (const track of selectedTracks.value) {
    const side = typeof track.court_side === 'string' ? track.court_side.toLowerCase() : null
    if ((side === 'left' || side === 'right') && track.team_id && !teamIdBySide.has(side))
      teamIdBySide.set(side, track.team_id)
  }

  if (focusEvent) {
    const canonical = canonicalEvents.find(event => event.id === focusEvent.id)
    const side = focusEvent.courtSide
    if (side && canonical?.team_id) teamIdBySide.set(side, canonical.team_id)
  }

  if (replay) {
    teamIdBySide.set('left', replay.rally.left_team.id)
    teamIdBySide.set('right', replay.rally.right_team.id)
  }

  // Most analytics rows identify the actor's side only. If that gives us one
  // team, the other side is unambiguous for a two-team match.
  if (teamIdBySide.size === 1 && teamById.size === 2) {
    const knownTeamId = [...teamIdBySide.values()][0]
    const otherTeam = [...teamById.values()].find(team => team.id !== knownTeamId)
    const missingSide = teamIdBySide.has('left') ? 'right' : 'left'
    if (otherTeam) teamIdBySide.set(missingSide, otherTeam.id)
  }

  function labelForSide(side: 'left' | 'right'): CoachRouteMapSideLabel {
    const replayTeam = side === 'left' ? replay?.rally.left_team : replay?.rally.right_team
    const team = replayTeam ?? teamById.get(teamIdBySide.get(side) ?? '')
    return {
      teamShortName: team?.shortName || team?.name || (side === 'left' ? '左側' : '右側'),
      teamName: team?.name,
      tone: teamTone(team?.id),
      subjectRole:
        routeMapSubjectRole.value && routeMapSubjectSide.value === side
          ? routeMapSubjectRole.value
          : undefined,
    }
  }

  return { left: labelForSide('left'), right: labelForSide('right') }
})
const actionOptions = computed(() => {
  const byKey = new Map<string, { key: string; label: string; count: number }>()
  for (const event of eventState.events.value) {
    const current = byKey.get(event.actionKey)
    byKey.set(event.actionKey, {
      key: event.actionKey,
      label: event.actionLabel,
      count: (current?.count ?? 0) + 1,
    })
  }
  const order = ['receive', 'set', 'spike', 'serve', 'serve_receive', 'hit']
  return [...byKey.values()].sort(
    (left, right) => order.indexOf(left.key) - order.indexOf(right.key),
  )
})
const filteredEvents = computed(() =>
  selectedActionKey.value === 'all'
    ? eventState.events.value
    : eventState.events.value.filter(event => event.actionKey === selectedActionKey.value),
)
const selectedActionOutcome = computed(() => {
  const wins = filteredEvents.value.filter(event => event.outcome === 'won').length
  const losses = filteredEvents.value.filter(event => event.outcome === 'lost').length
  const unknown = filteredEvents.value.length - wins - losses
  const resolved = wins + losses
  return {
    wins,
    losses,
    unknown,
    resolved,
    rate: resolved ? wins / resolved : null,
  }
})
const activeActionEventId = computed(
  () => focusedActionEvent.value?.id ?? selectedActionEvent.value?.id ?? null,
)
const selectedRallyEvents = computed(() => {
  const rallyId = selectedActionEvent.value?.rallyId
  if (!rallyId) return []
  return setScopedCanonicalEvents.value
    .filter(event => event.rally_id === rallyId)
    .map<CoachPlayerActionEvent>(event => ({
      id: event.id,
      rallyId: event.rally_id,
      setNumber: event.set_number,
      rallyOrdinal: event.rally_ordinal,
      analysisRunId: event.analysis_run_id ?? 'human-ball-event',
      trackId: event.track_id ?? -1,
      anchorTimeUs: event.anchor_time_us,
      actionKey: event.action_key,
      actionLabel: event.action_key === 'hit' ? 'HIT' : actionDisplayLabel(event.action_key),
      actionConfidence: event.action_confidence,
      resultKey:
        event.result_key === 'success' || event.result_key === 'failure' ? event.result_key : null,
      routeStart: event.route_start,
      routeEnd: event.route_end,
      courtSide:
        event.court_side === 'left' || event.court_side === 'right' ? event.court_side : null,
      outcome: event.outcome,
    }))
    .sort((left, right) => Number(BigInt(left.anchorTimeUs) - BigInt(right.anchorTimeUs)))
})
// The replay dialog can navigate through every contact in the rally, including
// events outside the page's current action filter. Do not close it when that
// list changes; only a deliberate subject/view change should dismiss it.
watch([viewMode, selectedPlayerId, selectedTrackKey, selectedTeamId], () => {
  selectedActionEvent.value = null
  focusedActionEvent.value = null
})
const allActionEventAnchors = computed(() =>
  (analytics.value?.action_events ?? []).map(event => ({
    rallyId: event.rally_id,
    anchorTimeUs: event.anchor_time_us,
  })),
)
const selectedRouteSummary = computed(() =>
  summarizeCoachActionRoutes(filteredEvents.value, allActionEventAnchors.value),
)
const selectedActionLabel = computed(() =>
  selectedActionKey.value === 'all'
    ? '全部球種'
    : (actionOptions.value.find(option => option.key === selectedActionKey.value)?.label ??
      '所選球種'),
)
const selectedRouteMapLabel = computed(() => selectedActionLabel.value)
const highlightSubjectLabel = computed(() => {
  if (viewMode.value === 'players' && selectedPlayer.value)
    return `#${selectedPlayer.value.jersey_number} ${selectedPlayer.value.name}`
  if (viewMode.value === 'tracks' && selectedLocalTrack.value) {
    const identity = selectedMappedPlayer.value
      ? `#${selectedMappedPlayer.value.jersey_number} ${selectedMappedPlayer.value.name}`
      : trackIdentityLabel(selectedLocalTrack.value)
    return `${trackLabel(selectedLocalTrack.value)} · ${identity}`
  }
  return selectedTeam.value?.name ?? '隊伍'
})
const selectedActionReplay = computed(() =>
  selectedActionEvent.value
    ? (eventState.replays.get(selectedActionEvent.value.rallyId) ?? null)
    : null,
)
const selectedActionReplayLoading = computed(() =>
  selectedActionEvent.value ? eventState.isReplayLoading(selectedActionEvent.value.rallyId) : false,
)
type CoachActorOption = {
  id: string
  label: string
  teamId: string
  teamLabel: string
  jerseyNumber: string
  playerName: string
  position: RosterPosition
  disabled?: boolean
  disabledReason?: string
}
const actorOptions = computed<CoachActorOption[]>(() =>
  (analytics.value?.players ?? []).map(player => ({
    id: player.roster_entry_id,
    label: `#${player.jersey_number} ${player.name}`,
    teamId: player.team_id,
    teamLabel:
      analytics.value?.teams.find(team => team.id === player.team_id)?.shortName ?? '未分隊',
    jerseyNumber: player.jersey_number,
    playerName: player.name,
    position: player.position,
  })),
)

function replayContactForEvent(
  event: CoachPlayerActionEvent | null,
  replay: NonNullable<typeof selectedActionReplay.value>,
) {
  const contacts = replay.analysis?.contact_events ?? []
  if (!event || !contacts.length) return null
  const exact = contacts.find(contact => contact.anchor_time_us === event.anchorTimeUs)
  if (exact) return exact
  const target = BigInt(event.anchorTimeUs)
  return contacts.reduce((closest, contact) => {
    if (!closest) return contact
    const closestDistance =
      BigInt(closest.anchor_time_us) > target
        ? BigInt(closest.anchor_time_us) - target
        : target - BigInt(closest.anchor_time_us)
    const distance =
      BigInt(contact.anchor_time_us) > target
        ? BigInt(contact.anchor_time_us) - target
        : target - BigInt(contact.anchor_time_us)
    return distance < closestDistance ? contact : closest
  }, contacts[0] ?? null)
}

const selectedActionContact = computed(() =>
  selectedActionEvent.value && selectedActionReplay.value
    ? replayContactForEvent(selectedActionEvent.value, selectedActionReplay.value)
    : null,
)
const selectedActionActorId = computed(() => {
  const eventId = selectedActionEvent.value?.id
  if (!eventId) return null
  if (actionActorOverrides.value.has(eventId))
    return actionActorOverrides.value.get(eventId) ?? null
  return selectedActionContact.value?.ball_event?.actor?.roster_entry_id ?? null
})
const selectedActionActorOptions = computed(() => {
  const replay = selectedActionReplay.value
  const contact = selectedActionContact.value
  if (!replay?.analysis || !contact) return actorOptions.value
  const frame = BigInt(contact.resolved_frame_index ?? contact.anchor_frame_index)
  const available = new Set(
    replay.analysis.tracks
      .filter(
        track =>
          BigInt(track.first_frame_index) <= frame && BigInt(track.last_frame_index) >= frame,
      )
      .map(track => track.identity?.roster_entry_id)
      .filter((id): id is string => Boolean(id)),
  )
  return actorOptions.value.map(option => ({
    ...option,
    disabled: !available.has(option.id),
    disabledReason: available.has(option.id) ? undefined : '此回合目前沒有可用的人物軌跡',
  }))
})

function trackForActor(
  replay: NonNullable<typeof selectedActionReplay.value>,
  contact: NonNullable<typeof selectedActionContact.value>,
  actorRosterEntryId: string,
) {
  const frame = BigInt(contact.resolved_frame_index ?? contact.anchor_frame_index)
  return replay.analysis?.tracks.find(
    track =>
      track.identity?.roster_entry_id === actorRosterEntryId &&
      BigInt(track.first_frame_index) <= frame &&
      BigInt(track.last_frame_index) >= frame,
  )
}

async function correctActionActor(actorRosterEntryId: string | null) {
  const event = selectedActionEvent.value
  const replay = selectedActionReplay.value
  const contact = selectedActionContact.value
  if (!event || !replay || !contact) return
  if (!selectedAnalysisReviewRunId.value) {
    actorCorrectionError.value = '這筆球路沒有可編輯的分析版本，請回標記端修正'
    return
  }
  actorCorrectionPending.value = true
  actorCorrectionError.value = null
  try {
    if (actorRosterEntryId === null)
      selectedAnalysisReview.clearContactActorOverride(contact.key_point_id)
    else {
      const track = trackForActor(replay, contact, actorRosterEntryId)
      if (!track) throw new Error('這名球員在目前擊球畫格沒有可用軌跡')
      selectedAnalysisReview.setContactActor(contact.key_point_id, track.track_id)
    }
    await selectedAnalysisReview.applyChanges()
    actionActorOverrides.value = new Map(actionActorOverrides.value).set(
      event.id,
      actorRosterEntryId,
    )
    await eventState.loadReplay(event.rallyId, { force: true })
  } catch (cause) {
    actorCorrectionError.value = cause instanceof Error ? cause.message : '球員關聯更新失敗'
  } finally {
    actorCorrectionPending.value = false
  }
}
const analyticsErrorMessage = computed(() => {
  const message = analyticsState.error.value?.message
  if (!message) return ''
  if (message === 'Unexpected error.')
    return '分析服務版本與本地資料庫尚未同步。請完成資料庫 migration 後重試。'
  return message
})

watch(
  analytics,
  value => {
    if (
      !selectedPlayerId.value ||
      !value?.players.some(player => player.roster_entry_id === selectedPlayerId.value)
    )
      selectedPlayerId.value = orderedPlayers.value[0]?.roster_entry_id ?? null
    if (!selectedTeamId.value || !value?.teams.some(team => team.id === selectedTeamId.value))
      selectedTeamId.value = value?.teams[0]?.id ?? null
    if (
      !selectedTrackKey.value ||
      !value?.tracks.some(track => trackKey(track) === selectedTrackKey.value)
    ) {
      const first = value?.tracks.find(track => !track.roster_entry_id) ?? value?.tracks[0]
      selectedTrackKey.value = first ? trackKey(first) : null
    }
    if (
      selectedSetNumber.value === null ||
      !availableSetNumbers.value.includes(selectedSetNumber.value)
    )
      selectedSetNumber.value = availableSetNumbers.value.at(-1) ?? null
  },
  { immediate: true },
)
watch([viewMode, actionOptions], () => {
  if (
    selectedActionKey.value !== 'all' &&
    !actionOptions.value.some(option => option.key === selectedActionKey.value)
  )
    selectedActionKey.value = 'all'
})
watch(selectedSetNumber, () => {
  selectedActionKey.value = 'all'
  selectedActionEvent.value = null
  focusedActionEvent.value = null
  const first = localTracks.value.find(track => !track.roster_entry_id) ?? localTracks.value[0]
  selectedTrackKey.value = first ? trackKey(first) : null
})

function trackKey(track: { analysis_run_id: string; track_id: number }) {
  return `${track.analysis_run_id}:${track.track_id}`
}

function teamTone(teamId: string | null | undefined): TeamTone {
  const index = analytics.value?.teams.findIndex(team => team.id === teamId) ?? -1
  return index === 1 ? 'red' : 'blue'
}

function teamToneClass(teamId: string | null | undefined) {
  return `team-tone-${teamTone(teamId)}`
}

function playerBadge(player: NonNullable<typeof selectedPlayer.value>) {
  return `[${player.position === 'UNSPECIFIED' ? '—' : player.position}] ${player.jersey_number}`
}

function playersForTeam(teamId: string) {
  return [...(analytics.value?.players.filter(player => player.team_id === teamId) ?? [])].sort(
    (left, right) =>
      Number(left.jersey_number) - Number(right.jersey_number) ||
      left.jersey_number.localeCompare(right.jersey_number, 'zh-Hant', { numeric: true }) ||
      left.name.localeCompare(right.name, 'zh-Hant'),
  )
}

function trackLabel(track: NonNullable<typeof selectedLocalTrack.value>) {
  return `ID ${String(track.track_id).padStart(2, '0')}`
}

function selectPlayer(playerId: string) {
  selectedPlayerId.value = playerId
  selectedActionKey.value = 'all'
  selectedActionEvent.value = null
}

function selectTrack(key: string) {
  selectedTrackKey.value = key
  selectedActionKey.value = 'all'
  selectedActionEvent.value = null
}

function selectTeam(teamId: string) {
  selectedTeamId.value = teamId
  selectedActionKey.value = 'all'
  selectedActionEvent.value = null
}

function openPlayer(playerId: string) {
  viewMode.value = 'players'
  selectPlayer(playerId)
}

function outcomeLabel(event: CoachPlayerActionEvent) {
  return event.resultKey === 'success'
    ? '成功'
    : event.resultKey === 'failure'
      ? '失敗'
      : '未填結果'
}

function refreshAfterIdentityChange() {
  void analyticsState.refresh()
  void eventState.refresh()
}

function openActionReplay(event: CoachPlayerActionEvent) {
  selectedActionEvent.value = event
  focusedActionEvent.value = null
  void eventState.loadReplay(event.rallyId)
}

function focusActionEvent(event: CoachPlayerActionEvent | null) {
  focusedActionEvent.value = event
  if (event) void eventState.loadReplay(event.rallyId)
}

function setEventCount(setNumber: number) {
  return (analytics.value?.action_events ?? []).filter(event => event.set_number === setNumber)
    .length
}

function setTeamScore(setNumber: number, teamId: string) {
  return analytics.value?.sets.find(set => set.set_number === setNumber)?.team_points[teamId] ?? 0
}

function playerEvents(playerId: string) {
  return setScopedCanonicalEvents.value.filter(event => event.roster_entry_id === playerId)
}

function playerSetActionCounts(playerId: string) {
  const counts: Record<string, number> = {}
  for (const event of playerEvents(playerId))
    counts[event.action_key] = (counts[event.action_key] ?? 0) + 1
  return counts
}

function playerSetRallyCount(playerId: string) {
  return new Set(playerEvents(playerId).map(event => event.rally_id)).size
}

const BALL_TYPE_LABELS: Record<string, string> = {
  serve: '發',
  receive: '接',
  serve_receive: '接發',
  set: '舉',
  spike: '殺',
  hit: '擊',
  contact: '擊',
}

function compactActionCounts(counts: Record<string, number>) {
  return ['receive', 'set', 'spike', 'serve', 'serve_receive', 'hit', 'contact']
    .map(key => ({ key, label: BALL_TYPE_LABELS[key]!, count: counts[key] ?? 0 }))
    .filter(item => item.count > 0)
}

function actionCount(counts: Record<string, number>) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0)
}

function teamActionCounts(teamId: string) {
  const counts: Record<string, number> = {}
  if (analytics.value?.action_events !== undefined) {
    const rosterIds = new Set(
      analytics.value.players
        .filter(player => player.team_id === teamId)
        .map(player => player.roster_entry_id),
    )
    let hasProjectedTeam = false
    for (const event of setScopedCanonicalEvents.value) {
      if (event.team_id !== null && event.team_id !== undefined) hasProjectedTeam = true
      if (
        event.team_id === teamId ||
        ((event.team_id === null || event.team_id === undefined) &&
          event.roster_entry_id !== null &&
          rosterIds.has(event.roster_entry_id))
      )
        counts[event.action_key] = (counts[event.action_key] ?? 0) + 1
    }
    if (hasProjectedTeam || Object.keys(counts).length || selectedSetNumber.value !== null)
      return compactActionCounts(counts)
  }
  for (const player of analytics.value?.players.filter(item => item.team_id === teamId) ?? [])
    for (const [key, count] of Object.entries(player.action_counts))
      counts[key] = (counts[key] ?? 0) + count
  return compactActionCounts(counts)
}
</script>

<template>
  <section class="players-view">
    <div v-if="analyticsState.pending.value" class="players-loading" aria-busy="true" />
    <div v-else-if="analyticsState.error.value && !analytics" class="players-state" role="alert">
      <CircleAlert :size="22" /><strong>球員資料載入失敗</strong
      ><span>{{ analyticsErrorMessage }}</span
      ><button type="button" @click="analyticsState.refresh">重試</button>
    </div>
    <div v-else-if="analytics" class="players-layout">
      <nav class="set-switcher" aria-label="局數切換">
        <div class="set-switcher__tabs" role="tablist" aria-label="選擇局數">
          <button
            v-for="setNumber in availableSetNumbers"
            :key="setNumber"
            type="button"
            role="tab"
            :aria-selected="selectedSetNumber === setNumber"
            :class="{ active: selectedSetNumber === setNumber }"
            @click="selectedSetNumber = setNumber"
          >
            <span>{{ legacyUnpartitionedSet ? '未分局資料' : `第 ${setNumber} 局` }}</span>
            <b v-if="analytics.teams.length >= 2 && !legacyUnpartitionedSet">
              {{ setTeamScore(setNumber, analytics.teams[0]!.id) }}
              <i>:</i>
              {{ setTeamScore(setNumber, analytics.teams[1]!.id) }}
            </b>
          </button>
        </div>
        <p v-if="legacyUnpartitionedSet" class="set-switcher__legacy">這是舊場次，沒有分局紀錄。</p>
      </nav>
      <aside class="entity-list" aria-label="分析對象">
        <header>
          <UiTabs
            v-model="viewMode"
            class="entity-mode"
            :options="viewTabs"
            aria-label="分析方式"
          />
        </header>
        <UiScrollArea class="entity-list__scroll">
          <div v-if="viewMode === 'players'">
            <section
              v-for="team in analytics.teams"
              :key="team.id"
              :class="['entity-list__group', teamToneClass(team.id)]"
            >
              <h2>
                <span>{{ team.name }}</span>
                <small>{{ playersForTeam(team.id).length }} 人</small>
              </h2>
              <button
                v-for="player in playersForTeam(team.id)"
                :key="player.roster_entry_id"
                type="button"
                :class="[
                  'entity-player-row',
                  teamToneClass(player.team_id),
                  { active: selectedPlayer?.roster_entry_id === player.roster_entry_id },
                ]"
                @click="selectPlayer(player.roster_entry_id)"
              >
                <span class="entity-jersey">{{ player.jersey_number }}</span>
                <span class="entity-player-copy">
                  <b>{{ player.name }}</b>
                  <small>{{ rosterPositionLabel(player.position) }}</small>
                </span>
                <span class="entity-total">
                  <b>{{ actionCount(playerSetActionCounts(player.roster_entry_id)) }}</b>
                  <small>擊球</small>
                </span>
                <span class="entity-actions" aria-label="球種摘要">
                  <i
                    v-for="item in compactActionCounts(
                      playerSetActionCounts(player.roster_entry_id),
                    )"
                    :key="item.key"
                    :style="{ '--action-color': actionColor(item.key) }"
                    >{{ item.label }} {{ item.count }}</i
                  ><small
                    v-if="
                      !compactActionCounts(playerSetActionCounts(player.roster_entry_id)).length
                    "
                    >本局尚無球種</small
                  >
                </span>
              </button>
            </section>
            <p v-if="!analytics.players.length" class="entity-list__empty">
              這場還沒有球員名單，可以先看「隊伍」。
            </p>
          </div>
          <div v-else-if="viewMode === 'tracks'">
            <section
              v-for="rally in analytics.rallies.filter(item =>
                localTracks.some(track => track.rally_id === item.id),
              )"
              :key="rally.id"
              class="entity-list__group"
            >
              <h2>第 {{ rally.set_number }} 局 · 回合 {{ rally.ordinal }}</h2>
              <button
                v-for="track in localTracks.filter(item => item.rally_id === rally.id)"
                :key="trackKey(track)"
                type="button"
                :class="{ active: selectedTrackKey === trackKey(track) }"
                @click="selectTrack(trackKey(track))"
              >
                <span>{{ trackLabel(track) }}</span
                ><b>{{ trackIdentityLabel(track) }}</b
                ><small>{{
                  track.court_side === 'left'
                    ? '左側'
                    : track.court_side === 'right'
                      ? '右側'
                      : '場側未知'
                }}</small>
              </button>
            </section>
            <p v-if="!localTracks.length" class="entity-list__empty">尚無片段追蹤資料</p>
          </div>
          <div v-else>
            <section class="entity-list__group team-entities">
              <h2>全隊統計</h2>
              <button
                v-for="team in analytics.teams"
                :key="team.id"
                type="button"
                :class="[teamToneClass(team.id), { active: selectedTeam?.id === team.id }]"
                @click="selectTeam(team.id)"
              >
                <span>{{ team.shortName || 'TEAM' }}</span
                ><b>{{ team.name }}</b
                ><span class="entity-actions" aria-label="隊伍球種摘要">
                  <i
                    v-for="item in teamActionCounts(team.id)"
                    :key="item.key"
                    :style="{ '--action-color': actionColor(item.key) }"
                    >{{ item.label }} {{ item.count }}</i
                  ><small v-if="!teamActionCounts(team.id).length">尚無球種</small>
                </span>
              </button>
            </section>
            <p v-if="!analytics.teams.length" class="entity-list__empty">尚無隊伍資料</p>
          </div>
        </UiScrollArea>
      </aside>

      <UiScrollArea
        ref="detailScrollArea"
        v-if="
          (viewMode === 'players' && selectedPlayer) ||
          (viewMode === 'tracks' && selectedLocalTrack) ||
          (viewMode === 'teams' && selectedTeam)
        "
        class="entity-detail-scroll"
      >
        <main class="entity-detail">
          <span ref="detailOverviewSentinel" class="entity-overview-sentinel" aria-hidden="true" />
          <section
            :class="[
              'entity-overview',
              teamToneClass(selectedOverviewTeamId),
              { 'is-stuck': detailOverviewStuck },
            ]"
          >
            <header class="entity-title">
              <div v-if="viewMode === 'players' && selectedPlayer">
                <span :class="['entity-badge', 'player', teamToneClass(selectedPlayerTeam?.id)]">
                  <strong>{{ selectedPlayer.jersey_number }}</strong>
                </span>
                <div class="entity-title__copy">
                  <p class="entity-title__meta">
                    <span
                      :class="['entity-team-mark', teamToneClass(selectedPlayerTeam?.id)]"
                      aria-hidden="true"
                    />
                    <span>{{ selectedPlayerTeam?.name }}</span>
                    <span class="entity-title__separator" aria-hidden="true">·</span>
                    <span>{{ rosterPositionLabel(selectedPlayer.position) }}</span>
                  </p>
                  <h1 :title="selectedPlayer.name">{{ selectedPlayer.name }}</h1>
                </div>
              </div>
              <div v-else-if="viewMode === 'tracks' && selectedLocalTrack">
                <span :class="['entity-badge', 'local', teamToneClass(selectedSubjectTeamId)]">
                  {{ trackLabel(selectedLocalTrack) }}
                </span>
                <div class="entity-title__copy">
                  <p class="entity-title__meta">
                    第 {{ selectedLocalTrack.set_number }} 局 · 回合
                    {{ selectedLocalTrack.rally_ordinal }} ·
                    {{
                      selectedLocalTrack.court_side === 'left'
                        ? '左側'
                        : selectedLocalTrack.court_side === 'right'
                          ? '右側'
                          : '場側未知'
                    }}
                  </p>
                  <h1 :title="trackIdentityLabel(selectedLocalTrack)">
                    {{ trackIdentityLabel(selectedLocalTrack) }}
                  </h1>
                </div>
              </div>
              <div v-else-if="selectedTeam">
                <span :class="['entity-badge', 'team', teamToneClass(selectedTeam.id)]">
                  {{ selectedTeam.shortName || 'TEAM' }}
                </span>
                <div class="entity-title__copy">
                  <p class="entity-title__meta">{{ selectedTeamPlayers.length }} 名球員</p>
                  <h1 :title="selectedTeam.name">{{ selectedTeam.name }}</h1>
                </div>
              </div>
            </header>

            <dl class="entity-measures">
              <template v-if="viewMode === 'players' && selectedPlayer">
                <div>
                  <dt>擊球</dt>
                  <dd>{{ playerEvents(selectedPlayer.roster_entry_id).length }}</dd>
                </div>
                <div>
                  <dt>佔全場</dt>
                  <dd>{{ (selectedShare * 100).toFixed(1) }}%</dd>
                </div>
                <div>
                  <dt>出現回合</dt>
                  <dd>{{ playerSetRallyCount(selectedPlayer.roster_entry_id) }}</dd>
                </div>
              </template>
              <template v-else-if="viewMode === 'tracks' && selectedLocalTrack">
                <div>
                  <dt>擊球</dt>
                  <dd>{{ eventState.events.value.length }}</dd>
                </div>
                <div>
                  <dt>球種</dt>
                  <dd>{{ actionOptions.length }}</dd>
                </div>
                <div>
                  <dt>球員</dt>
                  <dd class="mapping-state">{{ selectedMappedPlayer ? '已綁定' : '待分配' }}</dd>
                </div>
              </template>
              <template v-else-if="selectedTeam">
                <div>
                  <dt>擊球</dt>
                  <dd>{{ eventState.events.value.length }}</dd>
                </div>
                <div>
                  <dt>球種</dt>
                  <dd>{{ actionOptions.length }}</dd>
                </div>
                <div>
                  <dt>得分比例</dt>
                  <dd>
                    {{
                      selectedTeamWinRate === null
                        ? '—'
                        : `${(selectedTeamWinRate * 100).toFixed(1)}%`
                    }}
                  </dd>
                </div>
              </template>
            </dl>
          </section>

          <CoachTrackIdentityEditor
            v-if="viewMode === 'tracks' && selectedLocalTrack"
            :match-id="matchId"
            :analysis-run-id="selectedLocalTrack.analysis_run_id"
            :track-id="selectedLocalTrack.track_id"
            :team-id="selectedLocalTeamId"
            @changed="refreshAfterIdentityChange"
          />

          <section class="action-workspace">
            <header class="action-toolbar">
              <div class="action-heading">
                <h2>球路與落點</h2>
              </div>
              <div class="action-filters" aria-label="球種篩選">
                <button
                  type="button"
                  :class="{ active: selectedActionKey === 'all' }"
                  @click="selectedActionKey = 'all'"
                >
                  全部球種 <b>{{ eventState.events.value.length }}</b>
                </button>
                <button
                  v-for="option in actionOptions"
                  :key="option.key"
                  type="button"
                  :class="{ active: selectedActionKey === option.key }"
                  @click="selectedActionKey = option.key"
                >
                  <i :style="{ background: actionColor(option.key) }" />{{ option.label }}
                  <b>{{ option.count }}</b>
                </button>
              </div>
            </header>

            <div class="action-overview">
              <aside class="action-rate" aria-label="球路資料摘要">
                <div class="action-rate__primary">
                  <span>成功率</span>
                  <strong>{{
                    selectedActionOutcome.rate === null
                      ? '—'
                      : `${(selectedActionOutcome.rate * 100).toFixed(1)}%`
                  }}</strong>
                  <p>
                    {{ selectedActionOutcome.wins }} 勝 · {{ selectedActionOutcome.losses }} 負 ·
                    {{ selectedActionOutcome.unknown }} 未判定
                  </p>
                </div>
                <CoachHighlightExport
                  :match-id="matchId"
                  :events="filteredEvents"
                  :replays="exportClips"
                  :subject-label="highlightSubjectLabel"
                  :filter-label="selectedActionLabel"
                  :loading="eventState.pending.value"
                />
              </aside>
              <CoachBallRouteMap
                :events="filteredEvents"
                :label="selectedRouteMapLabel"
                :side-labels="routeMapSideLabels"
                :subject-side="routeMapSubjectSide"
                :selected-event-id="activeActionEventId"
                @select="openActionReplay"
                @focus="focusActionEvent"
              />
            </div>

            <section class="action-records">
              <header>
                <div>
                  <h2>每一球</h2>
                </div>
                <span>{{ filteredEvents.length }} 球，點一下看影片</span>
              </header>
              <div v-if="filteredEvents.length" class="action-records__scroll">
                <div class="action-records__list">
                  <button
                    v-for="event in filteredEvents"
                    :key="event.id"
                    type="button"
                    :class="{
                      'is-selected': activeActionEventId === event.id,
                      'is-faded': activeActionEventId && activeActionEventId !== event.id,
                    }"
                    @pointerenter="focusActionEvent(event)"
                    @pointerleave="focusActionEvent(null)"
                    @pointerdown="focusActionEvent(event)"
                    @pointerup="focusActionEvent(null)"
                    @pointercancel="focusActionEvent(null)"
                    @focus="focusActionEvent(event)"
                    @blur="focusActionEvent(null)"
                    @click="openActionReplay(event)"
                  >
                    <i :style="{ background: actionColor(event.actionKey) }" />
                    <div class="action-record__identity">
                      <strong>{{ event.actionLabel }}</strong
                      ><span>第 {{ event.setNumber }} 局第 {{ event.rallyOrdinal }} 回合</span>
                    </div>
                    <time>{{ formatActionTime(event.anchorTimeUs) }}</time>
                    <span class="action-record__outcome" :data-outcome="event.outcome">{{
                      outcomeLabel(event)
                    }}</span>
                    <ChevronRight :size="17" />
                  </button>
                </div>
              </div>
              <div v-else class="action-records__empty">
                <UserRoundSearch :size="20" /><strong>{{
                  eventState.error.value ? '球種紀錄載入失敗' : '沒有符合的紀錄'
                }}</strong
                ><span>{{ eventState.error.value?.message ?? '分析完成後會出現在這裡。' }}</span>
              </div>
            </section>
          </section>

          <section v-if="viewMode === 'teams' && selectedTeam" class="team-roster-summary">
            <header>
              <div>
                <h2>全隊球員</h2>
              </div>
              <span>{{ selectedTeamPlayers.length }} 人</span>
            </header>
            <div v-if="selectedTeamPlayers.length" class="team-roster-summary__rows">
              <button
                v-for="player in [...selectedTeamPlayers].sort(
                  (left, right) =>
                    playerEvents(right.roster_entry_id).length -
                    playerEvents(left.roster_entry_id).length,
                )"
                :key="player.roster_entry_id"
                type="button"
                @click="openPlayer(player.roster_entry_id)"
              >
                <span class="team-player-jersey">{{ player.jersey_number }}</span>
                <span class="team-player-copy">
                  <strong>{{ player.name }}</strong>
                  <small>{{ rosterPositionLabel(player.position) }}</small>
                </span>
                <span class="team-player-metric">
                  <b>{{ playerEvents(player.roster_entry_id).length }}</b>
                  <small>球路</small>
                </span>
                <span class="team-player-metric">
                  <b>{{ playerSetRallyCount(player.roster_entry_id) }}</b>
                  <small>回合</small>
                </span>
                <ChevronRight :size="17" />
              </button>
            </div>
            <p v-else>這支隊伍尚未建立球員名單。</p>
          </section>
        </main>
      </UiScrollArea>
      <main v-else class="players-state">尚無可分析資料。</main>
    </div>
    <CoachEventReplayDialog
      :match-id="matchId"
      :open="selectedActionEvent !== null"
      :event="selectedActionEvent"
      :events="selectedRallyEvents"
      :replay="selectedActionReplay"
      :side-labels="routeMapSideLabels"
      :loading="selectedActionReplayLoading"
      :actor-options="selectedActionActorOptions"
      :selected-actor-id="selectedActionActorId"
      :actor-correction-pending="actorCorrectionPending"
      :actor-correction-error="actorCorrectionError"
      @close="selectedActionEvent = null"
      @select="openActionReplay"
      @correct-actor="correctActionActor"
    />
  </section>
</template>

<style scoped>
.players-view {
  height: 100%;
}
.players-loading {
  height: 100%;
  background: var(--shade);
}
.players-state {
  height: 100%;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
}
.players-state button {
  min-height: 44px;
  padding: 0 22px;
  border: 0;
  border-radius: 6px;
  background: var(--ink);
  color: var(--chalk);
  font-weight: 600;
}
.team-tone-blue {
  --kit: var(--home);
}
.team-tone-red {
  --kit: var(--away);
}
.players-layout {
  height: 100%;
  display: grid;
  grid-template-rows: 60px minmax(0, 1fr);
  grid-template-columns: clamp(260px, 27vw, 330px) minmax(0, 1fr);
}
.players-layout button {
  font: inherit;
  cursor: pointer;
}
.players-layout :is(button, a):focus-visible {
  outline: 2px solid var(--ink) !important;
  outline-offset: -2px;
}
.set-switcher {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 0 12px;
  border-bottom: 1px solid var(--rule);
}
.set-switcher__tabs {
  height: 100%;
  display: flex;
}
.set-switcher button {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 14px;
  border: 0;
  background: none;
  color: var(--slate);
  font-size: 0.98rem;
  font-weight: 600;
}
.set-switcher button.active {
  box-shadow: inset 0 -2px var(--ink);
  color: var(--ink);
}
.set-switcher b {
  font-family: var(--figures);
  font-size: 1.05rem;
  font-variant-numeric: tabular-nums;
  font-weight: 660;
}
.set-switcher i {
  font-style: normal;
}
.set-switcher__legacy {
  margin: 0;
  color: var(--slate);
  font-size: 0.9rem;
}

.entity-list {
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  border-right: 1px solid var(--rule);
}
.entity-list > header {
  padding: 10px 14px;
}
.entity-list__scroll {
  height: 100%;
  min-height: 0;
}
.entity-list__group h2 {
  position: sticky;
  z-index: 2;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0;
  padding: 9px 18px 9px 15px;
  border-left: 3px solid var(--kit, var(--rule));
  background: var(--paper);
  font-size: 0.92rem;
  font-weight: 650;
}
.entity-list__group h2 small {
  color: var(--slate);
  font-size: 0.82rem;
  font-weight: 500;
}
.entity-list__group button {
  width: 100%;
  min-height: 56px;
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) auto;
  align-items: center;
  gap: 0 12px;
  padding: 8px 18px 8px 14px;
  border: 0;
  border-bottom: 1px solid var(--rule);
  background: none;
  color: var(--ink);
  text-align: left;
}
@media (hover: hover) {
  .entity-list__group button:hover {
    background: var(--shade);
  }
}
.entity-list__group button.active {
  background: #fff;
  box-shadow: inset 3px 0 var(--ink);
}
.entity-list__group button > :is(b, small),
.entity-player-copy :is(b, small) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entity-list__group button b {
  font-size: 0.96rem;
  font-weight: 600;
}
.entity-list__group button small {
  color: var(--slate);
  font-size: 0.8rem;
}
.entity-jersey {
  font-family: var(--figures);
  font-size: 1.25rem;
  font-weight: 680;
  text-align: center;
}
.entity-player-copy {
  min-width: 0;
}
.entity-total {
  text-align: right;
}
.entity-list__group .entity-total b {
  font-family: var(--figures);
  font-size: 1.15rem;
  font-weight: 660;
}
.entity-actions {
  grid-column: 2 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin-top: 4px;
}
.entity-actions i {
  color: var(--slate);
  font-size: 0.8rem;
  font-style: normal;
}
.entity-list__empty {
  padding: 20px 18px;
  color: var(--slate);
}

.entity-detail-scroll {
  height: 100%;
  min-height: 0;
}
.entity-detail {
  padding: 0 26px 30px;
}
.entity-overview-sentinel {
  display: block;
  height: 1px;
}
.entity-overview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px 30px;
  padding: 22px 0;
}
.entity-title {
  min-width: 0;
}
.entity-title > div {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 20px;
}
.entity-badge {
  flex: none;
  padding-left: 14px;
  border-left: 4px solid var(--kit, var(--rule));
  font-family: var(--figures);
  font-size: 1.5rem;
  font-weight: 700;
  line-height: 58px;
}
.entity-badge.player strong {
  font-size: 3.6rem;
  font-weight: 720;
}
.entity-title__copy {
  min-width: 0;
}
.entity-title__meta {
  display: flex;
  gap: 7px;
  margin: 0;
  color: var(--slate);
  font-size: 0.92rem;
}
.entity-title h1 {
  margin: 2px 0 0;
  font-size: 1.55rem;
  font-weight: 680;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.entity-measures {
  display: flex;
  margin: 0;
}
.entity-measures > div {
  min-width: 70px;
  padding: 0 22px;
}
.entity-measures > div + div {
  border-left: 1px solid var(--rule);
}
.entity-measures dt {
  color: var(--slate);
  font-size: 0.86rem;
  white-space: nowrap;
}
.entity-measures dd {
  margin: 4px 0 0;
  font-family: var(--figures);
  font-size: 1.7rem;
  font-variant-numeric: tabular-nums;
  font-weight: 680;
  line-height: 1.2;
  white-space: nowrap;
}
.entity-measures .mapping-state {
  font-family: inherit;
  font-size: 1.1rem;
}
.action-heading {
  display: none;
}
.action-filters {
  position: sticky;
  top: 0;
  display: flex;
  overflow-x: auto;
  border-bottom: 1px solid var(--rule);
}
.action-filters button {
  min-height: 48px;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  border: 0;
  background: none;
  color: var(--slate);
  font-size: 0.95rem;
  font-weight: 600;
}
.action-filters button.active {
  box-shadow: inset 0 -2px var(--ink);
  color: var(--ink);
}
.action-filters i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.action-filters b {
  font-family: var(--figures);
  font-weight: 600;
}
.action-overview {
  display: grid;
  gap: 16px;
  margin-top: 16px;
}
.action-rate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
.action-rate__primary {
  display: flex;
  align-items: baseline;
  gap: 14px;
}
.action-rate__primary span,
.action-rate__primary p {
  margin: 0;
  color: var(--slate);
  font-size: 0.95rem;
}
.action-rate__primary strong {
  font-family: var(--figures);
  font-size: 2rem;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
.action-records,
.team-roster-summary {
  margin-top: 30px;
}
.action-records > header,
.team-roster-summary > header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--rule);
}
.action-records h2,
.team-roster-summary h2 {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 650;
}
.action-records > header span,
.team-roster-summary > header span {
  color: var(--slate);
  font-size: 0.9rem;
}
.action-records__scroll {
  max-height: 480px;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.action-records__list button,
.team-roster-summary__rows button {
  width: 100%;
  min-height: 56px;
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto 70px 18px;
  align-items: center;
  gap: 16px;
  padding: 6px 4px;
  border: 0;
  border-bottom: 1px solid var(--rule);
  background: none;
  color: var(--ink);
  text-align: left;
}
.team-roster-summary__rows button {
  grid-template-columns: 42px minmax(0, 1fr) 64px 64px 18px;
}
@media (hover: hover) {
  .action-records__list button:hover,
  .team-roster-summary__rows button:hover {
    background: #fff;
  }
}
.action-records__list button.is-selected {
  background: #fff;
}
.action-records__list button > i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.action-record__identity {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 14px;
}
.action-record__identity strong {
  font-weight: 620;
}
.action-record__identity span,
.action-records time {
  color: var(--slate);
  font-size: 0.9rem;
  font-variant-numeric: tabular-nums;
}
.action-record__outcome {
  color: var(--slate);
  font-size: 0.92rem;
  text-align: right;
}
.action-record__outcome[data-outcome='won'] {
  color: #12805a;
  font-weight: 650;
}
.action-record__outcome[data-outcome='lost'] {
  color: #b8323a;
}
.action-records__empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 40px 0;
  color: var(--slate);
}
.team-player-jersey {
  font-family: var(--figures);
  font-size: 1.25rem;
  font-weight: 680;
  text-align: center;
}
.team-player-copy {
  min-width: 0;
  display: grid;
}
.team-player-copy small,
.team-player-metric small {
  color: var(--slate);
  font-size: 0.82rem;
}
.team-player-metric {
  display: grid;
  justify-items: end;
}
.team-player-metric b {
  font-family: var(--figures);
  font-size: 1.1rem;
}
@media (max-width: 860px) {
  .players-layout {
    grid-template-columns: 230px minmax(0, 1fr);
  }
  .entity-detail {
    padding-inline: 16px;
  }
  .action-rate {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
