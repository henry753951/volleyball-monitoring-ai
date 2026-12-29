<script setup lang="ts">
import { POINT_RESULT_MS, type PointHero } from '~/utils/replay/pointPlay'
import { stakeOf, type Side } from '~/utils/stage/stageHighlights'
import type { StageScore } from '~/utils/stage/stagePresentation'

/** The end of a point: who got it and how, between the two scores. */
const props = defineProps<{
  score: StageScore
  winner: Side
  left: Side
  hero?: PointHero | null
}>()
const order = computed<Side[]>(() => (props.left === 'home' ? ['home', 'away'] : ['away', 'home']))
const who = computed(() => {
  const player = props.hero?.player
  return player ? [player.jersey, player.name].filter(Boolean).join(' ') : null
})
/** What the point was worth, when it was worth more than one. */
const WORTH = { set: '拿下這一局', level: '追平', lead: '超前' } as const
const worth = computed(() => {
  const { home, away, setNumber } = props.score
  const stake = stakeOf({ home: home.points, away: away.points }, props.winner, setNumber)
  return stake && WORTH[stake]
})
/** The old score is read first, then the new one takes its place. */
const COUNT_MS = 320
const counted = ref(false)
const timer = setTimeout(() => (counted.value = true), COUNT_MS)
onBeforeUnmount(() => clearTimeout(timer))
const points = (side: Side) =>
  props.score[side].points - (side === props.winner && !counted.value ? 1 : 0)
</script>
<template>
  <div class="point-result" :class="winner" :style="{ animationDuration: POINT_RESULT_MS + 'ms' }">
    <template v-for="(side, index) in order" :key="side">
      <div v-if="index" class="point-result__why">
        <strong
          >{{ hero?.words ?? '得分' }}<i v-if="worth">{{ worth }}</i></strong
        >
        <StageFit v-if="who" :text="who" :width="380" :size="32" :weight="640" />
      </div>
      <div class="point-result__side" :class="[side, { won: side === winner, last: index }]">
        <StageFit :text="score[side].team.name" :width="190" :size="36" :weight="680" />
        <b
          ><Transition name="count"
            ><span :key="points(side)">{{ points(side) }}</span></Transition
          ></b
        >
      </div>
    </template>
  </div>
</template>

<style scoped>
.point-result {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  display: flex;
  height: 112px;
  color: #fff;
  background: #0b0d10;
  font-variant-numeric: tabular-nums;
  animation: point ease both;
}
.point-result.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.point-result__why {
  width: 440px;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 10px;
  background: var(--kit);
  color: var(--kit-ink);
}
.point-result__why strong {
  font-size: 48px;
  font-weight: 840;
  line-height: 1;
}
.point-result__why i {
  margin-left: 14px;
  padding: 3px 12px;
  border-radius: 6px;
  background: var(--kit-ink);
  color: var(--kit);
  font-size: 28px;
  font-style: normal;
  vertical-align: 7px;
}
.point-result__side {
  width: 330px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  color: #c3ccd6;
}
.point-result__side.last {
  flex-direction: row-reverse;
}
.point-result__side.won {
  color: #fff;
}
.point-result__side b {
  position: relative;
  width: 116px;
  height: 100%;
  overflow: hidden;
  font-size: 66px;
  font-weight: 800;
}
.point-result__side b span {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.count-enter-active,
.count-leave-active {
  transition: transform 260ms cubic-bezier(0.2, 0, 0, 1);
}
.count-enter-from {
  transform: translateY(100%);
}
.count-leave-to {
  transform: translateY(-100%);
}
@keyframes point {
  0%,
  100% {
    opacity: 0;
    transform: translateY(10px);
  }
  11%,
  90% {
    opacity: 1;
    transform: translateY(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .point-result {
    animation: none;
  }
  .count-enter-active,
  .count-leave-active {
    transition: none;
  }
}
</style>
