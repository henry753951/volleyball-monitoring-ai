<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { fastest, type Flight } from '~/utils/court/flights'
import { stageTeams } from '~/utils/stage/stagePresentation'
import { shortName } from '~/utils/stage/stageText'

/**
 * The fastest serves and attacks. Every one is a ball that flies as far as it was fast, and gets
 * there in its own time. Whose they are is always known, even without a name.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  flights: readonly Flight[]
  /** Without a choice both lists. */
  show?: 'serve' | 'spike'
  /** One set only. */
  setNumber?: number | null
  still?: boolean
}>()
const SHOWN = 5
/** The way of the fastest one takes this long; a slower ball takes longer for less. */
const FASTEST_S = 0.62
const teams = computed(() => stageTeams(props.match))
const flown = computed(() =>
  props.setNumber
    ? props.flights.filter(flight => flight.hit.set_number === props.setNumber)
    : props.flights,
)
const lists = computed(() =>
  (['serve', 'spike'] as const)
    .filter(kind => !props.show || props.show === kind)
    .map(kind => {
      const best = fastest(flown.value, kind, SHOWN)
      const most = best[0]?.kmh ?? 1
      const rows = best.map(flight => {
        const side: 'home' | 'away' = flight.hit.team_id === teams.value?.home.id ? 'home' : 'away'
        const player = props.analytics?.players.find(
          item => item.roster_entry_id === flight.hit.roster_entry_id,
        )
        return {
          id: flight.id,
          rally: { kind: 'rally', rallyId: flight.hit.rally_id } as const,
          side,
          kmh: flight.kmh!,
          share: flight.kmh! / most,
          team: teams.value?.[side].name ?? '',
          jersey: player?.jersey_number ?? '',
          name: shortName(player?.name ?? teams.value?.[side].name ?? '', 18),
          when: `第 ${flight.hit.set_number} 局 第 ${flight.hit.rally_ordinal} 球`,
        }
      })
      return {
        kind,
        title: kind === 'serve' ? '發球' : '殺球',
        first: rows[0],
        rest: rows.slice(1),
      }
    }),
)
const timing = (row: { share: number }, index: number) => ({
  '--far': row.share,
  '--takes': `${FASTEST_S / row.share}s`,
  '--starts': `${0.5 + index * 0.13}s`,
})
</script>

<template>
  <div class="speeds" :class="{ one: show, still }">
    <header>
      <h1>最快球速</h1>
      <span>{{ setNumber ? `第 ${setNumber} 局` : '整場' }}　估算值</span>
    </header>
    <section v-for="list in lists" :key="list.kind">
      <div v-if="list.first" class="best" :class="list.first.side" :style="timing(list.first, 0)">
        <StagePlane :name="list.first.team" :side="list.first.side" low />
        <h2>{{ list.title }}</h2>
        <strong><StageCount :to="list.first.kmh" :still="still" /><small>km/h</small></strong>
        <p>
          <b v-if="list.first.jersey">{{ list.first.jersey }}</b
          ><StageFit
            :text="list.first.name"
            :size="50"
            :width="380"
            :weight="760"
            :widest="106"
          /><StageJump class="when" :to="list.first.rally" what="播這一球">{{
            list.first.when
          }}</StageJump>
        </p>
        <i class="best__ball"><StageBall :size="168" /></i>
      </div>
      <p v-else class="none">{{ list.title }}　尚無資料</p>
      <ol>
        <li
          v-for="(row, index) in list.rest"
          :key="row.id"
          :class="row.side"
          :style="timing(row, index + 1)"
        >
          <p>
            <b v-if="row.jersey">{{ row.jersey }}</b
            ><StageFit
              :text="row.name"
              :size="34"
              :width="300"
              :weight="660"
              :widest="104"
            /><StageJump class="when" :to="row.rally" what="播這一球">{{ row.when }}</StageJump>
          </p>
          <div class="way">
            <i class="tail" />
            <i class="flier"><StageBall :size="46" /></i>
            <strong><StageCount :to="row.kmh" :at="index * 3" :still="still" /></strong>
          </div>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.speeds {
  position: absolute;
  inset: 64px 100px 54px;
  display: grid;
  grid-template: auto minmax(0, 1fr) / 1fr 1fr;
  gap: 30px 70px;
  color: var(--chalk);
  line-height: 1;
}
.speeds.one {
  grid-template-columns: 1fr;
  padding: 0 260px;
}
header {
  grid-column: 1 / -1;
  display: flex;
  align-items: baseline;
  gap: 30px;
  animation: lift var(--board-in) both;
}
h1,
h2,
p {
  margin: 0;
}
h1 {
  font-size: 76px;
  font-weight: 780;
}
header span {
  color: #c3cad3;
  font-size: 32px;
  font-weight: 580;
}
.best,
li {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.best.away,
li.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
/* The fastest one: the colour of its team, with the ball that comes flying in. */
.best {
  position: relative;
  height: 372px;
  isolation: isolate;
  box-sizing: border-box;
  padding: 34px 44px;
  color: var(--kit-ink);
  clip-path: polygon(0 0, 100% 0, calc(100% - 55px) 100%, 0 100%);
  animation: open var(--plate) both;
}
h2 {
  font-size: 40px;
  font-weight: 720;
}
.best strong {
  display: flex;
  align-items: baseline;
  gap: 18px;
  margin-top: 18px;
  font-size: 208px;
  font-stretch: 92%;
  font-weight: 860;
  letter-spacing: -0.02em;
  line-height: 0.86;
}
.best small {
  font-size: 46px;
  font-weight: 700;
  letter-spacing: 0;
}
.best p {
  position: absolute;
  bottom: 34px;
  left: 44px;
  display: flex;
  align-items: baseline;
  gap: 18px;
  white-space: nowrap;
}
.best b {
  font-size: 50px;
  font-weight: 840;
}
.best p .when {
  font-size: 27px;
  font-weight: 600;
  opacity: 0.86;
}
.best__ball {
  position: absolute;
  top: 74px;
  right: 132px;
  animation: arrive 0.62s 0.34s cubic-bezier(0.1, 0.7, 0.3, 1) both;
}
ol {
  display: grid;
  gap: 4px;
  margin: 22px 0 0;
  padding: 0;
  list-style: none;
}
li {
  height: 102px;
  display: grid;
  align-content: center;
  gap: 12px;
  animation: lift var(--board-in) calc(var(--starts) - 0.2s) both;
}
li p {
  display: flex;
  align-items: baseline;
  gap: 14px;
  white-space: nowrap;
}
li b {
  font-size: 34px;
  font-weight: 820;
}
li p .when {
  color: #aab4bf;
  font-size: 24px;
  font-weight: 560;
}
.way {
  position: relative;
  height: 46px;
  /* Room for the figure behind the farthest ball. */
  margin-right: 128px;
}
/* A trail that gets thicker towards the ball. */
.tail {
  position: absolute;
  inset: 13px auto 13px 0;
  width: calc(100% * var(--far) - 22px);
  background: var(--kit);
  clip-path: polygon(0 44%, 100% 0, 100% 100%, 0 56%);
  transform-origin: left;
  animation: grow var(--takes) var(--starts) linear both;
}
.flier {
  position: absolute;
  top: 0;
  left: calc(100% * var(--far) - 46px);
  animation: fly var(--takes) var(--starts) linear both;
}
.way strong {
  position: absolute;
  top: 0;
  left: calc(100% * var(--far) + 16px);
  font-size: 48px;
  font-weight: 800;
  line-height: 46px;
}
.none {
  display: grid;
  height: 372px;
  place-content: center;
  background: #ffffff0d;
  color: #c3cad3;
  font-size: 38px;
}
.still *,
.still :deep(*) {
  animation: none !important;
}
@keyframes grow {
  from {
    transform: scaleX(0);
  }
}
@keyframes fly {
  from {
    left: -46px;
    transform: rotate(-900deg);
  }
}
@keyframes arrive {
  from {
    transform: translate(-900px, 130px) rotate(-760deg) scale(0.5);
  }
}
@keyframes open {
  from {
    clip-path: polygon(0 0, 0 0, 0 100%, 0 100%);
  }
}
@keyframes lift {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .speeds *,
  .speeds :deep(*) {
    animation: none !important;
  }
}
</style>
