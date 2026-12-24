<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageScene } from '~/lib/stageLink'
import { stageLeaders, stageSheets, type Side } from '~/utils/stageHighlights'
import { leadingSide, stageSets, stageTeamRows } from '~/utils/stagePresentation'

/** Figures painted on the floor. Everything grows out of the net, home to the left. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: StageScene
}>()
const SIDES: readonly Side[] = ['home', 'away']

const sets = computed(() => stageSets(props.match).filter(set => set.home + set.away > 0))
const sheets = computed(() => new Map(stageSheets(props.match).map(s => [s.setNumber, s.points])))

const rows = computed(() => (props.analytics ? stageTeamRows(props.match, props.analytics) : []))
const share = (value: number, row: { home: number; away: number }) =>
  value / Math.max(row.home, row.away, 1)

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
    <p v-if="scene.kind === 'card'" class="boards__title">{{ match.title }}</p>
    <p v-else-if="heading" class="boards__heading">{{ heading }}</p>

    <ol v-if="scene.kind === 'sets'" class="sets">
      <li v-for="(set, index) in sets" :key="set.number" :style="{ '--i': index }">
        <em>第 {{ set.number }} 局</em>
        <div v-for="side in SIDES" :key="side" :class="[side, { won: set.winner === side }]">
          <b>{{ set[side] }}</b>
          <span
            class="ticks"
            :class="{ tight: (sheets.get(set.number)?.length ?? 0) > 46 }"
            aria-hidden="true"
            ><i
              v-for="point in sheets.get(set.number) ?? []"
              :key="point.rallyId"
              :class="{ point: point.winner === side }"
          /></span>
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
            ><BitsCountUp :to="row[side]" :delay="0.55 + index * 0.07" :duration="0.9" /><small
              v-if="row.unit"
              >{{ row.unit }}</small
            ></b
          >
          <span><i :style="{ width: `${share(row[side], row) * 100}%` }" /></span>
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
.boards__title {
  position: absolute;
  top: 176px;
  right: 200px;
  left: 200px;
  overflow: hidden;
  color: var(--mist);
  font-size: 32px;
  font-weight: 500;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  animation: rise 0.6s 0.5s both;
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
  animation: rise 0.6s 0.35s both;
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
  animation: rise 0.7s calc(0.4s + var(--i) * 0.06s) cubic-bezier(0.16, 1, 0.3, 1) both;
}

.sets {
  display: grid;
  align-content: center;
  gap: 10px;
}
.sets li {
  height: 142px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 200px;
  background: linear-gradient(90deg, #1b2026b3, #14171ce6 50%, #1b2026b3);
  box-shadow: inset 0 1px #ffffff1a;
}
.sets em {
  position: absolute;
  inset: 0;
  line-height: 142px;
  text-align: center;
}
.sets li > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0 0 40px;
  color: #ffffff80;
}
.sets li > .home {
  flex-direction: row-reverse;
}
.sets li > .away {
  padding: 0 40px 0 0;
}
.sets li > .won {
  color: var(--chalk);
}
.sets b {
  font-size: 104px;
  font-stretch: 94%;
  font-weight: 640;
  line-height: 1;
}
.sets .won b {
  font-weight: 760;
}
.ticks {
  display: flex;
  align-items: center;
  gap: 5px;
}
.ticks.tight {
  gap: 2px;
}
.ticks i {
  width: 4px;
  height: 4px;
  border-radius: 1px;
  background: #ffffff40;
}
.ticks i.point {
  height: 44px;
  background: var(--kit);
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
  animation: grow 0.9s calc(0.55s + var(--i) * 0.07s) cubic-bezier(0.16, 1, 0.3, 1) both;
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
  background: linear-gradient(90deg, #1b2026d9, #14171cd9);
  box-shadow: inset 0 1px #ffffff1a;
}
.leaders li:first-child {
  background: linear-gradient(90deg, color-mix(in srgb, var(--kit) 58%, #14171c), #14171cd9 78%);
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
    transform: translateY(26px);
  }
}
@keyframes grow {
  from {
    width: 0;
  }
}
</style>
