<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { fastest, type Flight } from '~/utils/court/flights'
import { stageTeams } from '~/utils/stage/stagePresentation'

/** The fastest serves and attacks. Whose they are is always known, even without a name. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  flights: readonly Flight[]
  /** Without a choice both lists. */
  show?: 'serve' | 'spike'
}>()
const teams = computed(() => stageTeams(props.match))
const lists = computed(() =>
  (['serve', 'spike'] as const)
    .filter(kind => !props.show || props.show === kind)
    .map(kind => {
      const rows = fastest(props.flights, kind, 5).map(flight => {
        const side = flight.hit.team_id === teams.value?.home.id ? 'home' : 'away'
        const player = props.analytics?.players.find(
          item => item.roster_entry_id === flight.hit.roster_entry_id,
        )
        return {
          id: flight.id,
          side,
          kmh: flight.kmh!,
          team: teams.value?.[side].name ?? '',
          player: player ? `${player.jersey_number} ${player.name}` : null,
          when: `第 ${flight.hit.set_number} 局 第 ${flight.hit.rally_ordinal} 球`,
        }
      })
      return {
        kind,
        title: kind === 'serve' ? '最快發球' : '最快殺球',
        rows,
      }
    }),
)
</script>

<template>
  <div class="speeds" :class="{ one: show }">
    <section v-for="list in lists" :key="list.kind">
      <h2>{{ list.title }}</h2>
      <ol>
        <li
          v-for="(row, index) in list.rows"
          :key="row.id"
          :class="row.side"
          :style="{ '--i': index }"
        >
          <b
            ><BitsCountUp :to="row.kmh" :delay="0.1 + index * 0.05" :duration="0.7" /><small
              >km/h</small
            ></b
          >
          <p>
            <strong>{{ row.player ?? row.team }}</strong
            ><span>{{ row.player ? `${row.team} · ` : '' }}{{ row.when }}</span>
          </p>
        </li>
      </ol>
      <p v-if="!list.rows.length">還沒有數據</p>
    </section>
    <footer>由 3D 球路預測估算</footer>
  </div>
</template>

<style scoped>
.speeds {
  position: absolute;
  inset: 84px 110px 60px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 110px;
  color: var(--chalk);
}
.speeds.one {
  grid-template-columns: 1fr;
}
.speeds h2 {
  margin: 0 0 22px;
  font-size: 60px;
  font-weight: 760;
  line-height: 1.1;
}
.speeds ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
/* One line: the figure with its unit, then whose it was. The fastest one leads by its size. */
.speeds li {
  --kit: var(--home);
  position: relative;
  height: 128px;
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  align-items: center;
  gap: 34px;
  padding-left: 34px;
  border-top: 1px solid #ffffff2e;
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * 0.05s) both;
}
.speeds li.away {
  --kit: var(--away);
}
.speeds li::before {
  position: absolute;
  top: 26px;
  bottom: 26px;
  left: 0;
  width: 12px;
  background: var(--kit);
  content: '';
}
.speeds li b {
  display: flex;
  align-items: baseline;
  gap: 12px;
  font-size: 92px;
  font-weight: 760;
  letter-spacing: -0.01em;
  line-height: 1;
}
.speeds li b small {
  color: #c3cad3;
  font-size: 34px;
  font-weight: 640;
  letter-spacing: 0;
}
.speeds li:first-child {
  height: 250px;
  grid-template-columns: 1fr;
  align-content: center;
  gap: 14px;
  border-top: 0;
}
.speeds li:first-child b {
  gap: 20px;
  font-size: 176px;
  font-weight: 820;
}
.speeds li:first-child b small {
  font-size: 56px;
}
.speeds li p {
  min-width: 0;
  display: grid;
  gap: 4px;
  margin: 0;
  overflow: hidden;
  white-space: nowrap;
}
.speeds li:first-child p {
  display: flex;
  align-items: baseline;
  gap: 20px;
}
.speeds strong {
  overflow: hidden;
  font-size: 36px;
  font-weight: 680;
  line-height: 1.25;
  text-overflow: ellipsis;
}
.speeds li:first-child strong {
  font-size: 46px;
}
.speeds span {
  color: #c3cad3;
  font-size: 26px;
}
.speeds footer {
  position: absolute;
  bottom: 0;
  left: 0;
  color: #98a2ae;
  font-size: 22px;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
