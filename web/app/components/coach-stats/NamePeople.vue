<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { formatActionTime } from '~/utils/coach/coachPlayerActions'
import {
  byRally,
  hitsLine,
  hitsOfTrack,
  trackedPeople,
  trackKey,
  type MatchHit,
} from '~/utils/coach/playerBoard'
import { byPlay } from '~/utils/scout/scoutReport'

/** Says who the people are that the match has no name for yet: a rally, the person, the name. */
const props = defineProps<{
  match: CoachMatchState['match'] | null
  analytics: CoachMatchAnalytics
  hits: readonly MatchHit[]
  tracks: CoachMatchAnalytics['tracks']
  labels: ReadonlyMap<string, string>
  /** The coach came from this hit to say who is who in its rally. */
  forHit: MatchHit | null
}>()
const emit = defineEmits<{ close: []; back: []; everyone: []; changed: [] }>()
const personChoice = useMatchChoice('person')
const whoChoice = useMatchChoice('who', value => value === 'named')

const people = computed(() => {
  const rallyId = props.forHit?.rally_id
  if (!rallyId) return trackedPeople(props.hits, props.tracks)
  return trackedPeople(
    (props.analytics.action_events ?? []).filter(hit => hit.rally_id === rallyId),
    props.analytics.tracks.filter(item => item.rally_id === rallyId),
    { everyone: true },
  )
})
/** The answer of the pages before has no people in it; the own one is on its way. */
const coming = computed(() => !props.tracks.length && props.hits.some(hit => hit.track_id !== null))
const who = computed({
  get: () => (people.value.named.length ? (whoChoice.value ?? 'unnamed') : 'unnamed'),
  set: value => (whoChoice.value = value === 'named' ? value : null),
})
const whoTabs = computed(() => [
  { value: 'unnamed', label: '還沒有名字', count: people.value.unnamed.length },
  { value: 'named', label: '有名字', count: people.value.named.length },
])
const setOf = computed(
  () => new Map(props.analytics.tracks.map(item => [item.rally_id, item.set_number])),
)
const rallies = computed(() =>
  byRally(who.value === 'named' ? people.value.named : people.value.unnamed).toSorted(
    (left, right) =>
      (setOf.value.get(left.rallyId) ?? 0) - (setOf.value.get(right.rallyId) ?? 0) ||
      left.ordinal - right.ordinal,
  ),
)
const manySets = computed(() => new Set(setOf.value.values()).size > 1)
const rallyName = (id: string, ordinal: number) =>
  (manySets.value ? `第 ${setOf.value.get(id)} 局 ` : '') + `第 ${ordinal} 球`
const roster = computed(
  () => new Map(props.analytics.players.map(player => [player.roster_entry_id, player])),
)
const teamName = (id: string | null) =>
  props.analytics.teams.find(team => team.id === id)?.name ?? null
const kitOf = (id: string | null) =>
  !id ? 'var(--line-2)' : props.analytics.teams[1]?.id === id ? 'var(--away)' : 'var(--home)'

/** Stays open after a name was given, although the person has left the list. */
const track = computed(
  () =>
    (props.forHit ? props.analytics.tracks : props.tracks).find(
      item => trackKey(item) === personChoice.value,
    ) ?? null,
)
// The person shown first is chosen as well: when others are named, the page must not move on to
// somebody else under the finger of the coach.
watch(
  [() => props.tracks, people],
  () => {
    if (track.value) return
    const first = rallies.value[0]?.people[0] ?? people.value.named[0]
    if (first) personChoice.value = first.key
  },
  { immediate: true },
)
const own = computed(() =>
  track.value
    ? hitsOfTrack(props.analytics.action_events ?? [], trackKey(track.value)).toSorted(byPlay)
    : [],
)
const teamId = computed(
  () =>
    roster.value.get(track.value?.roster_entry_id ?? '')?.team_id ??
    track.value?.team_id ??
    own.value.find(hit => hit.team_id)?.team_id ??
    null,
)
/** The name at a hit of the open person. It is only a hint: the people are told apart by side. */
const suggestion = computed(() => {
  if (track.value?.roster_entry_id) return null
  for (const hit of own.value) {
    const named = roster.value.get(hit.roster_entry_id ?? '')
    if (named && (!teamId.value || named.team_id === teamId.value))
      return { id: named.roster_entry_id, label: `#${named.jersey_number} ${named.name}` }
  }
  return null
})
const at = ref<number | null>(null)
const asked = ref(0)
const seconds = (hit: MatchHit) => Number(hit.anchor_time_us) / 1_000_000
watch(
  () => track.value && trackKey(track.value),
  () => {
    asked.value = 0
    at.value = own.value[0] ? seconds(own.value[0]) : null
  },
  { immediate: true },
)
function play(hit: MatchHit) {
  at.value = seconds(hit)
  asked.value += 1
}
</script>

<template>
  <section class="naming" aria-label="指定球員">
    <aside>
      <button type="button" class="naming__back" @click="emit('close')">
        <ChevronLeft :size="22" aria-hidden="true" />球員
      </button>
      <div v-if="forHit" class="naming__for">
        <UiButton variant="ghost" @click="emit('back')">回到這一球</UiButton>
        <UiButton variant="ghost" @click="emit('everyone')">看所有人</UiButton>
      </div>
      <UiTabs
        v-if="people.named.length"
        v-model="who"
        as="filter"
        fill
        :options="whoTabs"
        aria-label="哪些人"
      />
      <div class="naming__list">
        <section v-for="group in rallies" :key="group.rallyId">
          <h3>{{ rallyName(group.rallyId, group.ordinal) }}</h3>
          <UiRow
            v-for="person in group.people"
            :key="person.key"
            button
            class="naming__person"
            :title="
              roster.get(person.rosterEntryId ?? '')?.name ??
              (hitsLine(person.hits, labels) || '沒有擊球')
            "
            :number="roster.get(person.rosterEntryId ?? '')?.jersey_number"
            :sub="
              person.rosterEntryId && person.hits.length
                ? hitsLine(person.hits, labels)
                : (teamName(person.teamId) ?? undefined)
            "
            :figure="person.hits[0] ? formatActionTime(person.hits[0].anchor_time_us) : null"
            :active="personChoice === person.key"
            :edge="kitOf(person.teamId)"
            @click="personChoice = person.key"
          />
        </section>
        <UiSkeleton v-if="coming" :count="8" row="61px" />
        <UiState v-else-if="!rallies.length" compact title="每一球都有球員" />
      </div>
    </aside>
    <div v-if="track" class="naming__main">
      <CoachTrackIdentityEditor
        :key="trackKey(track)"
        :track="track"
        :players="analytics.players"
        :team-id="track.team_id ?? teamId"
        :suggestion="suggestion"
        @changed="emit('changed')"
      />
      <div v-if="own.length" class="naming__hits" role="group" aria-label="這個人的球">
        <UiButton v-for="hit in own" :key="hit.id" variant="secondary" @click="play(hit)"
          >{{ labels.get(hit.id) }} {{ formatActionTime(hit.anchor_time_us) }}</UiButton
        >
      </div>
      <WatchRallyPlayer
        v-if="match"
        :key="trackKey(track)"
        class="naming__video"
        :match="match"
        :rally-id="track.rally_id"
        :at="at"
        :until="at === null ? null : at + 3.5"
        :asked="asked"
        from="players"
      />
      <details>
        <summary>背號是怎麼認出來的？</summary>
        <p>從多個畫面讀球衣號碼，再比對隊伍和名單；部分發球會參考輪轉順序。人指定的名字優先。</p>
      </details>
    </div>
  </section>
</template>

<style scoped>
.naming {
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-columns: clamp(248px, 27vw, 320px) minmax(0, 1fr);
}
.naming aside {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--line);
}
.naming__back {
  min-height: 52px;
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--s1);
  padding: 0 var(--s3);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: var(--weight-strong);
  cursor: pointer;
}
.naming aside > :deep(.ui-tabs) {
  flex: none;
  padding: 0 var(--s3) var(--s2);
}
.naming__for {
  display: flex;
  flex: none;
  justify-content: space-between;
  border-block: 1px solid var(--line);
}
.naming__list {
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.naming h3 {
  position: sticky;
  z-index: 1;
  top: 0;
  margin: 0;
  padding: 0 var(--s4);
  background: var(--surface);
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  line-height: 32px;
}
.naming__person {
  /* A whole match can have hundreds of rows; the ones out of sight cost nothing. */
  content-visibility: auto;
  contain-intrinsic-size: auto 56px;
}
.naming__person :deep(.ui-row__figure) {
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.naming__main {
  container-type: inline-size;
  min-height: 0;
  display: grid;
  align-content: start;
  gap: var(--s4);
  padding: var(--s4) var(--s5) var(--s6);
  overflow: hidden auto;
}
.naming__hits {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.naming__video {
  height: min(calc(100cqw * 0.5625 + 156px), 70dvh);
}
.naming summary {
  min-height: var(--tap);
  color: var(--text-2);
  font-size: var(--text-sm);
  line-height: var(--tap);
  cursor: pointer;
}
.naming details p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
}
@media (max-width: 700px) {
  .naming {
    grid-template-rows: 40% minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
  }
  .naming aside {
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
  .naming__main {
    padding-inline: var(--s4);
  }
}
</style>
