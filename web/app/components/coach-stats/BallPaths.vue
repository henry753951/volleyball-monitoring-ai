<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { averageKmh, fastest, fromOwnSide, type Flight } from '~/utils/court/flights'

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
  <section class="paths" aria-label="球在空中的路線">
    <div class="paths__court">
      <CourtFlights
        :flights="shown"
        :color-of="colorOf"
        :colors="matchKits"
        :names="{ left: teams.home.name, right: teams.away.name }"
        :active="pickedId"
        interactive
        @pick="pickedId = pickedId === $event ? null : $event"
      />
      <UiButton v-if="picked" class="paths__play" @click="emit('film', picked)"
        >看這一球{{ picked.kmh ? `，約 ${picked.kmh} km/h` : ''
        }}<ChevronRight :size="18" aria-hidden="true"
      /></UiButton>
      <p v-else>拖曳轉動，點一條線看那一球</p>
    </div>
    <aside>
      <UiTabs v-model="kind" as="filter" fill :options="KINDS" aria-label="哪些球" />
      <UiTabs v-model="side" as="filter" fill :options="sides" aria-label="哪一隊" />
      <p class="paths__count">{{ shown.length }} 球</p>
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
      <small>球速由影片裡的球路估算</small>
    </aside>
  </section>
</template>

<style scoped>
.paths {
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(280px, 26vw, 340px);
}
.paths__court {
  position: relative;
  min-height: 0;
  overflow: hidden;
  background: var(--court-out);
}
.paths__court p,
.paths__play {
  position: absolute;
  bottom: var(--s4);
  left: var(--s5);
}
.paths__court p {
  margin: 0;
  padding: 4px var(--s2);
  background: var(--court-out);
  color: var(--text-2);
  font-size: var(--text-sm);
  pointer-events: none;
}
.paths aside {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
  overflow: hidden auto;
  border-left: 1px solid var(--line);
}
.paths__count {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.paths aside > div:not(.ui-tabs) {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--s3);
  margin-top: var(--s2);
  border-top: 3px solid var(--kit);
}
.paths strong {
  grid-column: 1 / -1;
  padding: var(--s2) 0;
}
.paths aside > div button:not([role]) {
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
.paths aside :is(span, small) {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.paths aside > small {
  margin-top: auto;
}
.paths b {
  font-family: var(--figures);
  font-size: var(--text-3xl);
  line-height: 1.15;
}
.paths em {
  margin-left: 6px;
  color: var(--text-2);
  font-size: var(--text-md);
  font-style: normal;
}
@media (max-width: 860px) {
  .paths {
    grid-template-rows: minmax(200px, 1fr) auto;
    grid-template-columns: minmax(0, 1fr);
  }
  .paths aside {
    gap: var(--s2);
    padding: var(--s2) var(--s3) var(--s3);
    border-top: 1px solid var(--line);
    border-left: 0;
  }
  .paths aside > * {
    flex: none;
  }
  .paths__court p,
  .paths__play {
    bottom: var(--s2);
    left: var(--s3);
  }
  .paths__count,
  .paths aside > small {
    display: none;
  }
  /* A team is one line: its name and its two fastest balls. */
  .paths aside > div:not(.ui-tabs) {
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0 var(--s4);
    margin: 0;
    padding-left: var(--s3);
    border-top: 0;
    border-left: 4px solid var(--kit);
  }
  .paths strong {
    grid-column: 1;
    overflow: hidden;
    padding: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .paths aside > div button:not([role]) {
    min-width: 92px;
  }
  .paths b {
    font-size: var(--text-2xl);
  }
  .paths em {
    margin-left: 3px;
    font-size: var(--text-xs);
  }
  .paths aside div small {
    display: none;
  }
}
</style>
