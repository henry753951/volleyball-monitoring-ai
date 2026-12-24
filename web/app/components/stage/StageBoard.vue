<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { stageScore, stageSets, stageTeamRows } from '~/utils/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  kind: 'card' | 'sets' | 'teams'
}>()
const score = computed(() => stageScore(props.match, null))
const sets = computed(() => stageSets(props.match))
const rows = computed(() => (props.analytics ? stageTeamRows(props.match, props.analytics) : []))
const share = (home: number, away: number) =>
  home + away > 0 ? `${(home / (home + away)) * 100}%` : '50%'
function nameStyle(name: string) {
  return { fontSize: `${stageNameSize(name, props.kind === 'card' ? 190 : 118)}px` }
}
</script>

<template>
  <div v-if="score" class="board" :class="kind">
    <div class="board__side home" />
    <div class="board__side away" />
    <header>
      <h2 :style="nameStyle(score.home.team.name)">{{ score.home.team.name }}</h2>
      <p v-if="kind === 'card'">VS</p>
      <p v-else>
        <b>{{ score.home.sets }}</b
        ><i>局數</i><b>{{ score.away.sets }}</b>
      </p>
      <h2 :style="nameStyle(score.away.team.name)">{{ score.away.team.name }}</h2>
    </header>
    <p v-if="kind === 'card'" class="board__title">{{ match.title }}</p>
    <ol v-else-if="kind === 'sets'" class="board__sets">
      <li
        v-for="(set, index) in sets"
        :key="set.number"
        :style="{ animationDelay: `${0.4 + index * 0.14}s` }"
      >
        <b :class="{ won: set.winner === 'home' }">{{ set.home }}</b
        ><span>第 {{ set.number }} 局</span
        ><b :class="{ won: set.winner === 'away' }">{{ set.away }}</b>
      </li>
    </ol>
    <ul v-else class="board__rows">
      <li
        v-for="(row, index) in rows"
        :key="row.label"
        :style="{ animationDelay: `${0.4 + index * 0.1}s` }"
      >
        <b
          ><BitsCountUp :to="row.home" :delay="0.5 + index * 0.1" :duration="1" /><small>{{
            row.unit
          }}</small></b
        >
        <div>
          <span>{{ row.label }}</span>
          <i
            :style="{
              '--share': share(row.home, row.away),
              animationDelay: `${0.6 + index * 0.1}s`,
            }"
          />
        </div>
        <b
          ><BitsCountUp :to="row.away" :delay="0.5 + index * 0.1" :duration="1" /><small>{{
            row.unit
          }}</small></b
        >
      </li>
    </ul>
  </div>
</template>

<style scoped>
.board {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #0b111b;
}
.board__side {
  position: absolute;
  inset: 0;
  background: var(--home);
  clip-path: polygon(0 0, 46% 0, 34% 100%, 0 100%);
  opacity: 0.24;
  animation: from-left 0.7s cubic-bezier(0.7, 0, 0.2, 1) both;
}
.board__side.away {
  background: var(--away);
  clip-path: polygon(66% 0, 100% 0, 100% 100%, 54% 100%);
  animation-name: from-right;
}
.board header {
  position: absolute;
  top: 74px;
  right: 110px;
  left: 110px;
  display: grid;
  grid-template-columns: 1fr 460px 1fr;
  align-items: center;
}
.board h2 {
  word-break: keep-all;
  margin: 0;
  font-size: 118px;
  font-weight: 800;
  line-height: 1;
}
.board h2:last-child {
  text-align: right;
}
.board header p {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 32px;
  margin: 0;
}
.board header b {
  font-size: 190px;
  font-weight: 800;
  line-height: 1;
}
.board header i {
  color: #ffd60a;
  font-size: 34px;
  font-style: normal;
  font-weight: 700;
}
.board.card header {
  top: 380px;
}
.board.card h2 {
  font-size: 190px;
}
.board.card header p {
  color: #ffd60a;
  font-size: 110px;
  font-weight: 800;
}
.board__title {
  position: absolute;
  right: 0;
  bottom: 220px;
  left: 0;
  margin: 0;
  color: #dbe3ec;
  font-size: 48px;
  font-weight: 600;
  text-align: center;
}
.board__sets,
.board__rows {
  position: absolute;
  right: 110px;
  bottom: 90px;
  left: 110px;
  display: grid;
  gap: 22px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.board li {
  animation: rise 0.5s cubic-bezier(0.2, 0.9, 0.2, 1) both;
}
.board__rows {
  top: 300px;
  align-content: center;
  gap: 38px;
}
.board__sets {
  top: 340px;
  align-content: center;
}
.board__sets li {
  display: grid;
  grid-template-columns: 1fr 300px 1fr;
  align-items: center;
  padding: 12px 0;
  border-bottom: 2px solid #ffffff26;
}
.board__sets b {
  color: #8d99a8;
  font-size: 138px;
  font-weight: 700;
  line-height: 1;
}
.board__sets b.won {
  color: #fff;
}
.board__sets b:last-child {
  text-align: right;
}
.board__sets span {
  color: #ffd60a;
  font-size: 44px;
  font-weight: 700;
  text-align: center;
}
.board__rows li {
  display: grid;
  grid-template-columns: 270px 1fr 270px;
  align-items: center;
  gap: 40px;
}
.board__rows b {
  font-size: 84px;
  font-weight: 700;
  line-height: 1;
}
.board__rows b:last-child {
  text-align: right;
}
.board__rows small {
  margin-left: 8px;
  color: #b9c4d1;
  font-size: 30px;
}
.board__rows div > span {
  display: block;
  margin-bottom: 10px;
  font-size: 34px;
  font-weight: 600;
  text-align: center;
}
.board__rows i {
  display: block;
  height: 16px;
  background: linear-gradient(90deg, var(--home) var(--share), var(--away) var(--share));
  animation: grow 0.8s cubic-bezier(0.3, 0, 0.2, 1) both;
}
@keyframes from-left {
  from {
    transform: translateX(-60%);
  }
}
@keyframes from-right {
  from {
    transform: translateX(60%);
  }
}
@keyframes grow {
  from {
    transform: scaleX(0);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(50px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .board * {
    animation-duration: 1ms !important;
    animation-delay: 0s !important;
  }
}
</style>
