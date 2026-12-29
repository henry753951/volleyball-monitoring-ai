<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageScene, TeamColors } from '~/lib/stage/stageLink'
import { BOARD } from '~/lib/stage/stageMotion'
import type { Flight } from '~/utils/court/flights'
import { rallyStories } from '~/utils/match/rallyStory'
import { stageLeaders, type Side } from '~/utils/stage/stageHighlights'
import { audienceRows, stageScore, stageSets, stageTeams } from '~/utils/stage/stagePresentation'

/** Figures on the footage. One grid for all of them: a title, then full lines from edge to edge. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: StageScene
  colors: TeamColors
  flights: readonly Flight[]
  still?: boolean
}>()
const SIDES: readonly Side[] = ['home', 'away']
const LEADERS = 5
const teams = computed(() => stageTeams(props.match))
const won = computed(() => stageScore(props.match, null))
const sets = computed(() => stageSets(props.match).filter(set => set.home + set.away > 0))
const stories = computed(() => rallyStories(props.match, props.analytics))
const inSet = (number: number) => stories.value.filter(story => story.setNumber === number)
const rows = computed(() => (props.analytics ? audienceRows(props.match, props.analytics) : []))
const leaders = computed(() => {
  if (!props.analytics) return null
  const all = stageLeaders(props.match, props.analytics)
  return { home: all.home.slice(0, LEADERS), away: all.away.slice(0, LEADERS) }
})
const other = (side: Side): Side => (side === 'home' ? 'away' : 'home')
</script>

<template>
  <div class="boards">
    <StageScoutStories
      v-if="
        scene.kind === 'distribution' || scene.kind === 'connections' || scene.kind === 'attackers'
      "
      :still="still"
      :match="match"
      :analytics="analytics"
      :scene="scene"
    />
    <template v-else-if="scene.kind === 'sets' && teams && won">
      <div class="sets" :style="{ '--sets': sets.length }">
        <span />
        <em>局數</em>
        <em v-for="set in sets" :key="set.number">第 {{ set.number }} 局</em>
        <template v-for="(side, index) in SIDES" :key="side">
          <div class="sets__team" :class="side" :style="{ '--i': index }">
            <i /><StageFit
              :text="teams[side].name"
              :size="92"
              :width="620"
              :weight="720"
              :widest="104"
            />
          </div>
          <b class="sets__won" :style="{ '--i': index }">{{ won[side].sets }}</b>
          <b
            v-for="set in sets"
            :key="set.number"
            :class="{ lost: set[side] < set[other(side)] }"
            :style="{ '--i': index }"
            >{{ set[side] }}</b
          >
        </template>
        <span /><span />
        <div v-for="set in sets" :key="set.number" class="sets__way" aria-hidden="true">
          <i
            v-for="story in inSet(set.number)"
            :key="story.rallyId"
            :class="story.side ?? 'open'"
          />
        </div>
      </div>
    </template>

    <template v-else-if="scene.kind === 'teams' && teams">
      <header class="versus">
        <div v-for="side in SIDES" :key="side" :class="side">
          <StageFit :text="teams[side].name" :size="64" :width="700" :weight="720" :widest="104" />
        </div>
      </header>
      <ul class="rows">
        <li v-for="(row, index) in rows" :key="row.label" :style="{ '--i': index }">
          <b
            v-for="side in SIDES"
            :key="side"
            :class="[side, { less: row[side] < row[other(side)] }]"
            ><BitsCountUp
              :to="row[side]"
              :delay="BOARD.inDelay + index * BOARD.step"
              :duration="BOARD.count"
          /></b>
          <em>{{ row.label }}</em>
          <span
            ><i class="home" :style="{ flexGrow: row.home }" /><i
              class="away"
              :style="{ flexGrow: row.away }"
          /></span>
        </li>
      </ul>
    </template>

    <div v-else-if="scene.kind === 'leaders' && teams" class="leaders">
      <section v-for="side in SIDES" :key="side" :class="side">
        <h2>
          <StageFit
            :text="teams[side].name"
            :size="46"
            :width="560"
            :weight="720"
            :widest="104"
          /><small>得分</small>
        </h2>
        <ol>
          <li
            v-for="(player, index) in leaders?.[side] ?? []"
            :key="player.id"
            :style="{ '--i': index }"
          >
            <strong>{{ player.jersey }}</strong>
            <div>
              <StageFit
                :text="player.name"
                :size="index ? 40 : 62"
                :width="500"
                :weight="index ? 620 : 720"
                :widest="104"
              />
              <small
                >殺球 {{ player.spikes
                }}<template v-if="player.blocks"> · 攔網 {{ player.blocks }}</template
                ><template v-if="player.aces"> · 發球 {{ player.aces }}</template></small
              >
            </div>
            <b>{{ player.points }}</b>
          </li>
        </ol>
      </section>
      <p v-if="leaders && !leaders.home.length && !leaders.away.length">還沒有得分紀錄</p>
    </div>

    <StageFlow
      v-else-if="scene.kind === 'flow'"
      :match="match"
      :analytics="analytics"
      :set-number="scene.setNumber"
    />
    <StageZones
      v-else-if="scene.kind === 'zones'"
      :match="match"
      :analytics="analytics"
      :scene="scene"
      :colors="colors"
      :still="still"
    />
    <StageRoutes
      v-else-if="scene.kind === 'routes'"
      :match="match"
      :analytics="analytics"
      :scene="scene"
      :colors="colors"
      :flights="flights"
      :still="still"
    />
    <StageSpeeds
      v-else-if="scene.kind === 'speeds'"
      :match="match"
      :analytics="analytics"
      :show="scene.show"
      :flights="flights"
    />
  </div>
</template>

<style scoped>
.boards {
  position: absolute;
  inset: 0;
  color: var(--chalk);
}
.boards ol,
.boards ul,
.boards p,
.boards h2 {
  margin: 0;
  padding: 0;
  list-style: none;
}
.boards em {
  color: #c3cad3;
  font-size: 30px;
  font-style: normal;
  font-weight: 550;
}
.home {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}

.sets {
  position: absolute;
  top: 210px;
  right: 110px;
  left: 110px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 190px repeat(var(--sets), minmax(150px, 220px));
  align-items: center;
  justify-items: end;
  row-gap: 26px;
}
.sets__team {
  justify-self: start;
  display: flex;
  align-items: center;
  gap: 28px;
}
.sets__team i {
  width: 22px;
  height: 110px;
  background: var(--kit);
}
.sets b {
  font-size: 128px;
  font-stretch: 92%;
  font-weight: 700;
  line-height: 1.1;
}
.sets .sets__won {
  font-weight: 800;
}
.sets .lost {
  color: #ffffff73;
}
.sets__team,
.sets b {
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * 0.08s) both;
}
/* How the points came: up is the team above, down the one below. */
.sets__way {
  width: calc(100% - 36px);
  height: 120px;
  display: flex;
  gap: 2px;
  margin-top: 30px;
  animation: rise var(--board-in) 0.3s both;
}
.sets__way i {
  height: 50px;
  flex: 1;
  background: var(--kit, transparent);
}
.sets__way .home {
  align-self: flex-start;
  margin-top: 8px;
}
.sets__way .away {
  align-self: flex-end;
  margin-bottom: 8px;
}

.versus {
  position: absolute;
  top: 84px;
  right: 110px;
  left: 110px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.versus div {
  height: 104px;
  display: flex;
  align-items: center;
  padding: 0 34px;
  background: var(--kit);
  color: var(--kit-ink);
  animation: open var(--plate) both;
}
.versus .away {
  justify-content: flex-end;
}
.rows {
  position: absolute;
  top: 224px;
  right: 110px;
  bottom: 70px;
  left: 110px;
  display: grid;
  align-content: space-between;
}
.rows li {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: end;
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * var(--board-step)) both;
}
.rows b {
  grid-row: 1;
  font-size: 104px;
  font-stretch: 92%;
  font-weight: 740;
  line-height: 1;
}
.rows b.home {
  grid-column: 1;
}
.rows b.away {
  grid-column: 3;
  text-align: right;
}
.rows .less {
  color: #ffffff80;
}
.rows em {
  grid-row: 1;
  grid-column: 2;
  padding-bottom: 12px;
  font-size: 34px;
}
.rows span:has(> i) {
  height: 12px;
  display: flex;
  grid-column: 1 / -1;
  gap: 8px;
  margin-top: 8px;
}
.rows span > i {
  min-width: 6px;
  flex-basis: 0;
  background: var(--kit);
}

.leaders {
  position: absolute;
  inset: 84px 110px 70px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 70px;
}
.leaders h2 {
  height: 84px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 30px;
  background: var(--kit);
  color: var(--kit-ink);
  animation: open var(--plate) both;
}
.leaders h2 small {
  font-size: 28px;
  font-weight: 600;
}
.leaders li {
  height: 128px;
  display: flex;
  align-items: center;
  gap: 30px;
  padding: 0 30px 0 0;
  border-bottom: 1px solid #ffffff2e;
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * var(--board-step)) both;
}
.leaders li:first-child {
  height: 200px;
}
.leaders strong {
  width: 104px;
  font-size: 54px;
  font-stretch: 90%;
  font-weight: 600;
  text-align: right;
}
.leaders li:first-child strong {
  font-size: 92px;
  font-weight: 760;
}
.leaders li > div {
  min-width: 0;
  flex: 1;
}
.leaders li small {
  display: block;
  margin-top: 12px;
  color: #c3cad3;
  font-size: 26px;
  font-weight: 500;
}
.leaders b {
  font-size: 80px;
  font-stretch: 92%;
  font-weight: 740;
  line-height: 1;
}
.leaders li:first-child b {
  font-size: 150px;
}
.leaders p {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 44px;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
@keyframes open {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
</style>
