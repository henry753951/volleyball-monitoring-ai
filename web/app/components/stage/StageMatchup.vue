<script setup lang="ts">
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { stageScore, stageSets, stageTeams } from '~/utils/stage/stagePresentation'

/** Who plays, standing on the footage, with what they have won so far. Before that only the names. */
const props = defineProps<{ match: CoachMatchState['match'] }>()
const SIDES = ['home', 'away'] as const
const teams = computed(() => stageTeams(props.match))
const score = computed(() => stageScore(props.match, null))
const sets = computed(() => stageSets(props.match).filter(set => set.home + set.away > 0))
</script>

<template>
  <div v-if="teams" class="matchup">
    <div class="matchup__teams" :style="{ '--sets': sets.length }">
      <template v-for="(side, index) in SIDES" :key="side">
        <div class="matchup__name" :class="side" :style="{ '--i': index }">
          <i /><StageFit
            :text="teams[side].name"
            :size="132"
            :width="1_000"
            :weight="720"
            :widest="106"
          />
        </div>
        <template v-if="sets.length && score">
          <b class="matchup__won" :style="{ '--i': index }">{{ score[side].sets }}</b>
          <span
            v-for="set in sets"
            :key="set.number"
            :class="{ lost: set[side] < set[side === 'home' ? 'away' : 'home'] }"
            :style="{ '--i': index }"
            >{{ set[side] }}</span
          >
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.matchup {
  position: absolute;
  inset: 0;
}
.matchup__teams {
  position: absolute;
  right: 110px;
  bottom: 84px;
  left: 110px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 150px repeat(var(--sets), 128px);
  align-items: center;
  row-gap: 14px;
  color: var(--chalk);
  text-align: right;
}
.matchup__teams > * {
  animation: up var(--board-in) calc(var(--board-delay) + var(--i) * 0.08s) both;
}
.matchup__name {
  --kit: var(--home);
  height: 146px;
  display: flex;
  grid-column: 1;
  align-items: center;
  gap: 34px;
  text-align: left;
}
.matchup__name i {
  width: 26px;
  height: 104px;
  background: var(--kit);
}
.matchup__name.away {
  --kit: var(--away);
}
.matchup__won {
  font-size: 132px;
  font-stretch: 92%;
  font-weight: 760;
  line-height: 1;
}
.matchup__teams > span {
  font-size: 64px;
  font-stretch: 94%;
  font-weight: 640;
  line-height: 1;
}
.matchup__teams > .lost {
  color: #ffffff8c;
}
@keyframes up {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
