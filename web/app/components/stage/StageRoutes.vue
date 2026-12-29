<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageScene, TeamColors } from '~/lib/stage/stageLink'
import { averageKmh, fastest, fromOwnSide, type Flight } from '~/utils/court/flights'
import { stageTeams } from '~/utils/stage/stagePresentation'
import { routesTitle } from '~/utils/stage/stageSubject'

/** Every serve and attack of the match in the air at once. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: Extract<StageScene, { kind: 'routes' }>
  colors: TeamColors
  flights: readonly Flight[]
  still?: boolean
}>()
const teams = computed(() => stageTeams(props.match))
const shown = computed(() => {
  const { scene } = props
  const own = teams.value
  if (!own) return []
  return props.flights
    .filter(
      flight =>
        (scene.show === 'all' ||
          (scene.show === 'won' ? flight.won : flight.kind === scene.show)) &&
        (!scene.side || flight.hit.team_id === own[scene.side].id) &&
        (!scene.rosterEntryId || flight.hit.roster_entry_id === scene.rosterEntryId),
    )
    .map(flight => fromOwnSide(flight, own.home.id))
})
const colorOf = (flight: Flight) =>
  flight.hit.team_id === teams.value?.home.id ? props.colors.home : props.colors.away
const player = computed(() =>
  props.analytics?.players.find(item => item.roster_entry_id === props.scene.rosterEntryId),
)
/** The name of a player stands above it already, see `StageWho`. */
const who = computed(() =>
  !player.value && props.scene.side && teams.value ? teams.value[props.scene.side].name : null,
)
const figures = computed(() => {
  const serves = shown.value.filter(flight => flight.kind === 'serve')
  const spikes = shown.value.filter(flight => flight.kind === 'spike')
  const top = fastest(shown.value, 'spike', 1)[0] ?? fastest(shown.value, 'serve', 1)[0]
  return [
    { label: '發球', value: serves.length, unit: '' },
    { label: '殺球', value: spikes.length, unit: '' },
    { label: '最快', value: top?.kmh ?? 0, unit: 'km/h' },
    { label: '平均', value: averageKmh(shown.value) ?? 0, unit: 'km/h' },
  ].filter(item => item.value)
})
</script>

<template>
  <div v-if="teams" class="routes">
    <CourtFlights
      class="routes__court"
      :flights="shown"
      :color-of="colorOf"
      :colors="colors"
      :names="{ left: teams.home.name, right: teams.away.name }"
      :still="still"
      :sharp="1.5"
    />
    <header :class="{ below: player }">
      <p v-if="who">{{ who }}</p>
      <h1>{{ routesTitle(scene.show, null) }}</h1>
    </header>
    <dl>
      <div v-for="item in figures" :key="item.label">
        <dt>{{ item.label }}</dt>
        <dd>
          <BitsCountUp :to="item.value" :delay="0.2" :duration="1.4" /><small v-if="item.unit">{{
            item.unit
          }}</small>
        </dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.routes {
  position: absolute;
  inset: 0;
  background: #0b0d10a6;
  color: var(--chalk);
}
.routes__court {
  position: absolute;
  inset: 0;
}
.routes header {
  position: absolute;
  top: 78px;
  left: 110px;
}
.routes header.below {
  top: 214px;
}
.routes p {
  margin: 0 0 8px;
  color: #d5dbe2;
  font-size: 40px;
  font-weight: 640;
  line-height: 1.2;
}
.routes h1 {
  margin: 0;
  font-size: 88px;
  font-weight: 760;
  line-height: 1.1;
}
.routes dl {
  position: absolute;
  right: 110px;
  bottom: 70px;
  display: flex;
  gap: 60px;
  margin: 0;
}
.routes dt {
  color: #c3cad3;
  font-size: 28px;
  font-weight: 550;
}
.routes dd {
  margin: 2px 0 0;
  font-size: 88px;
  font-stretch: 92%;
  font-weight: 760;
  line-height: 1;
}
.routes small {
  margin-left: 8px;
  color: #c3cad3;
  font-size: 30px;
  font-weight: 600;
}
</style>
