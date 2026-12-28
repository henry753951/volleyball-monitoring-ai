<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { averageKmh, fastest, fromOwnSide, type Flight } from '~/utils/flights'

/** Every serve and attack through the air, and how fast they were. */
const props = defineProps<{
  flights: readonly Flight[]
  teams: { home: { id: string; name: string }; away: { id: string; name: string } }
}>()
const emit = defineEmits<{ film: [flight: Flight] }>()
const SIDES = ['home', 'away'] as const
const KINDS = [
  { value: 'spike', label: '殺球' },
  { value: 'serve', label: '發球' },
  { value: 'won', label: '得分球' },
  { value: 'all', label: '全部' },
]
const kind = ref('spike')
const side = ref('both')
const sides = computed(() => [
  { value: 'both', label: '兩隊' },
  ...SIDES.map(value => ({ value: value as string, label: props.teams[value].name })),
])
const isHome = (flight: Flight) => flight.hit.team_id === props.teams.home.id
const shown = computed(() =>
  props.flights
    .filter(
      flight =>
        (kind.value === 'all' ||
          (kind.value === 'won' ? flight.won : flight.kind === kind.value)) &&
        (side.value === 'both' || isHome(flight) === (side.value === 'home')),
    )
    .map(flight => fromOwnSide(flight, props.teams.home.id)),
)
const colorOf = (flight: Flight) => (isHome(flight) ? matchKits.value.home : matchKits.value.away)
const pickedId = ref<string | null>(null)
const picked = computed(() => shown.value.find(flight => flight.id === pickedId.value) ?? null)
const speeds = computed(() =>
  SIDES.map(value => {
    const own = props.flights.filter(flight => flight.hit.team_id === props.teams[value].id)
    return {
      side: value,
      name: props.teams[value].name,
      rows: (['serve', 'spike'] as const).map(key => ({
        key,
        label: key === 'serve' ? '最快發球' : '最快殺球',
        top: fastest(own, key, 1)[0] ?? null,
        average: averageKmh(own.filter(flight => flight.kind === key)),
      })),
    }
  }),
)
</script>

<template>
  <section class="paths">
    <header>
      <h3>球在空中的路線</h3>
      <UiTabs v-model="side" as="filter" :options="sides" aria-label="哪一隊" />
      <UiTabs v-model="kind" as="filter" :options="KINDS" aria-label="哪些球" />
    </header>
    <div class="paths__court">
      <FlightsCourt
        :flights="shown"
        :color-of="colorOf"
        :colors="matchKits"
        :names="{ left: teams.home.name, right: teams.away.name }"
        :active="pickedId"
        interactive
        @pick="pickedId = pickedId === $event ? null : $event"
      />
      <UiButton v-if="picked" variant="secondary" class="paths__play" @click="emit('film', picked)"
        >看這一球{{ picked.kmh ? `，約 ${picked.kmh} km/h` : ''
        }}<ChevronRight :size="18" aria-hidden="true"
      /></UiButton>
      <p v-else>拖曳可以轉動，點一條線看那一球</p>
    </div>
    <h3>球速<small>由球在空中的路線估算</small></h3>
    <div class="paths__speeds">
      <div v-for="team in speeds" :key="team.side" :style="{ '--kit': `var(--${team.side})` }">
        <strong>{{ team.name }}</strong>
        <button
          v-for="row in team.rows"
          :key="row.key"
          type="button"
          :disabled="!row.top"
          @click="row.top && emit('film', row.top)"
        >
          <span>{{ row.label }}</span
          ><b>{{ row.top?.kmh ?? '–' }}<em v-if="row.top">km/h</em></b
          ><small v-if="row.average">平均 {{ row.average }}</small>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.paths header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
  margin-bottom: var(--s3);
}
.paths h3 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.paths header h3 {
  flex: 1;
}
.paths h3 small {
  margin-left: var(--s3);
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.paths__court {
  position: relative;
  height: clamp(320px, 54vh, 560px);
  margin-bottom: var(--s5);
  border-radius: var(--r2);
  background: var(--court-out);
  overflow: hidden;
}
.paths__court p,
.paths__play {
  position: absolute;
  bottom: var(--s3);
  left: var(--s4);
}
.paths__court p {
  margin: 0;
  padding: 4px var(--s2);
  background: var(--court-out);
  color: var(--text-2);
  font-size: var(--text-sm);
  pointer-events: none;
}
.paths__speeds {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
  gap: var(--s5);
  margin-top: var(--s3);
}
.paths__speeds > div {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-top: 3px solid var(--kit);
}
.paths strong {
  grid-column: 1 / -1;
  padding: var(--s2) 0;
}
.paths__speeds button {
  display: grid;
  align-content: start;
  justify-items: start;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.paths__speeds span,
.paths__speeds small {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.paths__speeds b {
  font-family: var(--figures);
  font-size: var(--text-3xl);
  line-height: 1.15;
}
.paths__speeds em {
  margin-left: 6px;
  color: var(--text-2);
  font-size: var(--text-md);
  font-style: normal;
}
</style>
