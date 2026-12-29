<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { audienceRows, stageTeams } from '~/utils/stage/stagePresentation'

/** Two teams against each other: from the middle every figure pushes towards its own side. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  still?: boolean
}>()
const SIDES = ['home', 'away'] as const
const teams = computed(() => stageTeams(props.match))
const rows = computed(() => (props.analytics ? audienceRows(props.match, props.analytics) : []))
const total = computed(() => rows.value[0])
const lines = computed(() =>
  rows.value.slice(1).map(row => ({ ...row, most: Math.max(1, row.home, row.away) })),
)
</script>

<template>
  <div v-if="teams && total" class="versus" :class="{ still }">
    <header>
      <div v-for="side in SIDES" :key="side" :class="side">
        <StagePlane :name="teams[side].name" :side="side" low />
        <StageFit :text="teams[side].name" :size="76" :width="520" :weight="780" :widest="108" />
        <b><StageCount :to="total[side]" :still="still" /></b>
      </div>
      <em>{{ total.label }}</em>
    </header>
    <ul>
      <li v-for="(row, index) in lines" :key="row.label" :style="{ '--i': index }">
        <template v-for="side in SIDES" :key="side">
          <span :class="[side, { less: row[side] < row.most }]">
            <b><StageCount :to="row[side]" :suffix="row.unit" :at="index * 3" :still="still" /></b
            ><i :style="{ '--share': row[side] / row.most }"
          /></span>
        </template>
        <em>{{ row.label }}</em>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.versus {
  position: absolute;
  inset: 0;
  color: var(--chalk);
}
.home {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
em {
  font-style: normal;
}
header {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 300px;
}
header div {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 978px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  padding: 0 150px 0 110px;
  isolation: isolate;
  color: var(--kit-ink);
  clip-path: polygon(0 0, 100% 0, calc(100% - 44px) 100%, 0 100%);
  animation: from-left var(--plate) both;
}
header .away {
  right: 0;
  left: auto;
  flex-direction: row-reverse;
  padding: 0 110px 0 150px;
  clip-path: polygon(44px 0, 100% 0, 100% 100%, 0 100%);
  animation-name: from-right;
}
header b {
  font-size: 250px;
  font-stretch: 86%;
  font-weight: 860;
  line-height: 0.8;
}
header em {
  position: absolute;
  bottom: -26px;
  left: 50%;
  padding: 10px 30px;
  background: #0b0d10;
  font-size: 34px;
  font-weight: 700;
  transform: translateX(-50%);
}
ul {
  position: absolute;
  inset: 356px 110px 60px;
  display: grid;
  align-content: space-evenly;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  height: 84px;
  display: grid;
  grid-template-columns: 1fr 330px 1fr;
  align-items: center;
}
li em {
  grid-row: 1;
  grid-column: 2;
  color: #dfe4ea;
  font-size: 36px;
  font-weight: 620;
  text-align: center;
  animation: fade 0.3s calc(0.12s + var(--i) * 0.07s) both;
}
li span {
  height: 100%;
  display: flex;
  grid-row: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 26px;
}
li .home {
  grid-column: 1;
}
li .away {
  flex-direction: row-reverse;
  grid-column: 3;
}
li b {
  font-size: 80px;
  font-stretch: 88%;
  font-weight: 800;
  line-height: 1;
}
/* The figure stays readable beside the longest bar, and every bar is as long as its figure. */
li i {
  width: max(8px, calc((100% - 190px) * var(--share)));
  flex: none;
  height: 64px;
  background: var(--kit);
  transform: skewX(-8.4deg);
  transform-origin: right center;
  animation: push 0.55s calc(0.14s + var(--i) * 0.07s) cubic-bezier(0.2, 0.9, 0.2, 1) both;
}
.away i {
  transform-origin: left center;
}
.less b {
  color: #ffffff8c;
  font-weight: 640;
}
.less i {
  opacity: 0.5;
}
.still * {
  animation: none !important;
}
@keyframes from-left {
  from {
    transform: translateX(-100%);
  }
}
@keyframes from-right {
  from {
    transform: translateX(100%);
  }
}
@keyframes push {
  from {
    transform: skewX(-8.4deg) scaleX(0);
  }
}
@keyframes fade {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .versus * {
    animation: none !important;
  }
}
</style>
