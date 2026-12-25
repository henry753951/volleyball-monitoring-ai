<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageScene } from '~/lib/stageLink'
import { BOARD } from '~/lib/stageMotion'
import { stageLeaders, type Side } from '~/utils/stageHighlights'
import { leadingSide, rowShare, stageSets, stageTeamRows } from '~/utils/stagePresentation'

/** Figures painted on the floor. Everything grows out of the net, home to the left. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: StageScene
}>()
const SIDES: readonly Side[] = ['home', 'away']

const sets = computed(() => stageSets(props.match).filter(set => set.home + set.away > 0))

const rows = computed(() => (props.analytics ? stageTeamRows(props.match, props.analytics) : []))

const LEADERS = 4
const heading = computed(() => {
  switch (props.scene.kind) {
    case 'sets':
      return '局數'
    case 'teams':
      return '兩隊比較'
    case 'leaders':
      return '得分'
    default:
      return ''
  }
})
const leaders = computed(() => {
  if (!props.analytics) return null
  const all = stageLeaders(props.match, props.analytics)
  return { home: all.home.slice(0, LEADERS), away: all.away.slice(0, LEADERS) }
})
</script>

<template>
  <div class="boards">
    <p v-if="heading" class="boards__heading">{{ heading }}</p>

    <ol v-if="scene.kind === 'sets'" class="sets">
      <li v-for="(set, index) in sets" :key="set.number" :style="{ '--i': index }">
        <em>第 {{ set.number }} 局</em>
        <div v-for="side in SIDES" :key="side" :class="[side, { won: set.winner === side }]">
          <b>{{ set[side] }}</b>
        </div>
      </li>
    </ol>

    <ul v-else-if="scene.kind === 'teams'" class="rows">
      <li v-for="(row, index) in rows" :key="row.label" :style="{ '--i': index }">
        <em>{{ row.label }}</em>
        <div
          v-for="side in SIDES"
          :key="side"
          :class="[side, { ahead: (leadingSide(row) ?? side) === side }]"
        >
          <b
            ><BitsCountUp
              :to="row[side]"
              :delay="BOARD.inDelay + index * BOARD.step"
              :duration="BOARD.count"
            /><small v-if="row.unit">{{ row.unit }}</small></b
          >
          <span><i :style="{ width: `${rowShare(row, side) * 100}%` }" /></span>
        </div>
      </li>
    </ul>

    <div v-else-if="scene.kind === 'leaders'" class="leaders">
      <ol v-for="side in SIDES" :key="side" :class="side">
        <li
          v-for="(player, index) in leaders?.[side] ?? []"
          :key="player.id"
          :style="{ '--i': index }"
        >
          <strong>{{ player.jersey }}</strong>
          <div>
            <StageFit :text="player.name" :size="42" :width="430" :weight="650" :widest="104" />
            <small>殺球 {{ player.spikes }}<i />發球 {{ player.aces }}</small>
          </div>
          <b>{{ player.points }}</b>
        </li>
      </ol>
      <p v-if="leaders && !leaders.home.length && !leaders.away.length">還沒有得分紀錄</p>
    </div>

    <StageFlow v-else-if="scene.kind === 'flow'" :match="match" :set-number="scene.setNumber" />
  </div>
</template>

<style scoped>
.boards {
  position: absolute;
  inset: 0;
}
.boards ol,
.boards ul,
.boards p {
  margin: 0;
  padding: 0;
  list-style: none;
}
.boards em {
  color: var(--mist);
  font-size: 28px;
  font-style: normal;
  font-weight: 500;
}
.home {
  --kit: var(--home);
}
.away {
  --kit: var(--away);
}
.boards__heading {
  position: absolute;
  top: 74px;
  right: 0;
  left: 0;
  color: var(--mist);
  font-size: 30px;
  font-weight: 500;
  line-height: 104px;
  text-align: center;
  animation: rise var(--board-in) var(--board-delay) both;
}
.sets,
.rows,
.leaders {
  position: absolute;
  top: 218px;
  right: 140px;
  bottom: 70px;
  left: 140px;
}
.boards li {
  position: relative;
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * var(--board-step)) both;
}

.sets {
  display: grid;
  align-content: center;
  gap: 12px;
}
.sets li {
  height: 132px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 260px;
  background: #171b20e6;
}
.sets em {
  position: absolute;
  inset: 0;
  line-height: 132px;
  text-align: center;
}
.sets li > div {
  display: flex;
  align-items: center;
  color: #ffffff80;
}
.sets li > .home {
  justify-content: flex-end;
}
.sets li > .won {
  color: var(--chalk);
}
.sets b {
  font-size: 120px;
  font-stretch: 94%;
  font-weight: 640;
  line-height: 1;
}
.sets .won b {
  font-weight: 760;
}

.rows {
  display: grid;
  align-content: center;
}
.rows li {
  height: 118px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 280px;
  border-top: 1px solid #ffffff1f;
}
.rows li:first-child {
  border: 0;
}
.rows em {
  position: absolute;
  inset: 0;
  line-height: 118px;
  text-align: center;
}
.rows li > div {
  display: flex;
  align-items: center;
  gap: 36px;
  color: #ffffff99;
}
.rows li > .home {
  flex-direction: row-reverse;
}
.rows li > .ahead {
  color: var(--chalk);
}
.rows b {
  width: 190px;
  flex: none;
  font-size: 74px;
  font-stretch: 94%;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
}
.rows .home b {
  text-align: right;
}
.rows small {
  margin-left: 6px;
  font-size: 26px;
  font-weight: 500;
}
.rows span:has(> i) {
  height: 8px;
  flex: 1;
  display: flex;
  border-radius: 4px;
  background: #ffffff14;
}
.rows .home span:has(> i) {
  justify-content: flex-end;
}
.rows span > i {
  height: 100%;
  border-radius: 4px;
  background: var(--kit);
  opacity: 0.6;
  animation: grow var(--plate) calc(var(--board-delay) + var(--i) * var(--board-step)) both;
}
.rows .home span > i {
  transform-origin: 100% 50%;
}
.rows .away span > i {
  transform-origin: 0 50%;
}
.rows .ahead span > i {
  opacity: 1;
}

.leaders {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 90px;
}
.leaders ol {
  display: grid;
  align-content: center;
  gap: 10px;
}
.leaders li {
  height: 156px;
  display: flex;
  align-items: center;
  gap: 30px;
  padding: 0 34px;
  background: #171b20e6;
  box-shadow: inset 5px 0 var(--kit);
}
.leaders li:not(:first-child) b {
  color: #ffffffb8;
}
.leaders strong {
  width: 76px;
  font-size: 46px;
  font-stretch: 90%;
  font-weight: 600;
  text-align: center;
}
.leaders li > div {
  min-width: 0;
  flex: 1;
}
.leaders small {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 12px;
  color: #c3cad3;
  font-size: 25px;
  font-weight: 500;
}
.leaders small i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}
.leaders b {
  font-size: 92px;
  font-stretch: 92%;
  font-weight: 740;
  line-height: 1;
}
.leaders p {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 40px;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
}
@keyframes grow {
  from {
    transform: scaleX(0);
  }
}
</style>
