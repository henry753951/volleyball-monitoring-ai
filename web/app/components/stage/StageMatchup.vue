<script setup lang="ts">
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { stageScore, stageSets, stageTeams } from '~/utils/stage/stagePresentation'

/**
 * Who plays: the doors that close between two pictures stay half open here, each with its team and
 * the sets it has, and the match goes on in the gap. Before the first point only the names.
 */
const props = defineProps<{ match: CoachMatchState['match']; still?: boolean }>()
const SIDES = ['home', 'away'] as const
const teams = computed(() => stageTeams(props.match))
const score = computed(() => stageScore(props.match, null))
const sets = computed(() => stageSets(props.match).filter(set => set.home + set.away > 0))
const begun = computed(() => sets.value.length > 0 && score.value !== null)
</script>

<template>
  <div v-if="teams" class="matchup" :class="{ begun, still }">
    <section v-for="side in SIDES" :key="side" :class="side">
      <StagePlane :name="teams[side].name" :side="side" />
      <StageFit
        :text="teams[side].name"
        :size="begun ? 128 : 170"
        :width="560"
        :weight="780"
        :widest="108"
      />
      <b v-if="begun">{{ score![side].sets }}</b>
    </section>
    <ol v-if="begun" aria-label="每局比分">
      <li v-for="(set, index) in sets" :key="set.number" :style="{ '--i': index }">
        <span :class="{ won: set.home > set.away }">{{ set.home }}</span>
        <span :class="{ won: set.away > set.home }">{{ set.away }}</span>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.matchup {
  --lean: 160px;
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.matchup > section {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 860px;
  box-sizing: border-box;
  padding: 104px 190px 0 110px;
  isolation: isolate;
  color: var(--kit-ink);
  clip-path: polygon(0 0, 100% 0, calc(100% - var(--lean)) 100%, 0 100%);
  animation: from-left 0.62s cubic-bezier(0.2, 0, 0, 1) both;
}
.matchup > section.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
  right: 0;
  left: auto;
  padding: 104px 110px 0 190px;
  text-align: right;
  clip-path: polygon(var(--lean) 0, 100% 0, 100% 100%, 0 100%);
  animation-name: from-right;
}
.matchup > section > :not(.plane) {
  animation: up 0.5s 0.24s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.matchup > section .fit {
  width: 560px;
}
.matchup > .away .fit {
  margin-left: auto;
}

.matchup > section b {
  position: absolute;
  bottom: 92px;
  left: 100px;
  font-size: 500px;
  font-stretch: 88%;
  font-weight: 860;
  line-height: 0.74;
  letter-spacing: -0.03em;
  animation-delay: 0.32s;
}
.matchup > .away b {
  right: 96px;
  left: auto;
}
.matchup:not(.begun) > section {
  display: grid;
  align-content: center;
  padding-top: 0;
}
ol {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 780px;
  width: 360px;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 16px;
  margin: 0;
  padding: 0;
  list-style: none;
  transform: skewX(-8.4deg);
}
li {
  display: flex;
  gap: 4px;
  animation: up 0.45s calc(0.5s + var(--i) * 0.09s) cubic-bezier(0.16, 1, 0.3, 1) both;
}
li span {
  width: 116px;
  height: 104px;
  display: grid;
  place-items: center;
  background: #0b0d10e6;
  color: #ffffff8c;
  font-size: 64px;
  font-stretch: 92%;
  font-weight: 700;
}
li .won {
  background: var(--chalk);
  color: #0b0d10;
  font-weight: 800;
}
.still * {
  animation: none !important;
}
@keyframes from-left {
  from {
    transform: translateX(-102%);
  }
}
@keyframes from-right {
  from {
    transform: translateX(102%);
  }
}
@keyframes up {
  from {
    opacity: 0;
    transform: translateY(46px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .matchup * {
    animation: none !important;
  }
}
</style>
