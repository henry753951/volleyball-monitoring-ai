<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { stakeOf, type Side } from '~/utils/stageHighlights'
import type { StageScore } from '~/utils/stagePresentation'
import type { PointHero } from '~/utils/pointPlay'

/**
 * The point, where everybody is looking: a band in the colour of the team cuts through the middle,
 * the score turns over, and the band leaves towards the score in the corner.
 */
const props = defineProps<{
  score: StageScore
  winner: Side
  /** The end of the court from which the winner comes. */
  fromLeft: boolean
  hero: PointHero | null
}>()
const other = computed<Side>(() => (props.winner === 'home' ? 'away' : 'home'))
const WORTH = { set: '拿下這一局', level: '追平', lead: '超前' } as const
const worth = computed(() => {
  const { home, away, setNumber } = props.score
  const stake = stakeOf({ home: home.points, away: away.points }, props.winner, setNumber)
  return stake && WORTH[stake]
})
const COUNT_MS = 430
const counted = ref(false)
const timer = setTimeout(() => (counted.value = true), COUNT_MS)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="moment" :class="[winner, { reverse: !fromLeft }]" role="status">
    <i class="moment__flash" />
    <div class="moment__band"><i /></div>
    <div class="moment__text">
      <div class="moment__who">
        <StageFit :text="score[winner].team.name" :size="124" :width="760" :weight="860" />
        <p>
          <strong>{{ hero?.words ?? '得分' }}</strong>
          <span v-if="hero?.player"
            ><b>{{ hero.player.jersey }}</b
            >{{ hero.player.name }}</span
          >
          <em v-if="worth">{{ worth }}</em>
        </p>
      </div>
      <div class="moment__score">
        <b class="own"
          ><Transition name="turn"
            ><span :key="String(counted)">{{
              score[winner].points - (counted ? 0 : 1)
            }}</span></Transition
          ></b
        ><i /><b>{{ score[other].points }}</b>
      </div>
    </div>
  </div>
</template>

<style scoped>
.moment {
  --kit: var(--home);
  --ink: var(--home-ink, #fff);
  --way: -1;
  position: absolute;
  inset: 0;
  overflow: hidden;
  color: var(--ink);
  pointer-events: none;
}
.moment.away {
  --kit: var(--away);
  --ink: var(--away-ink, #fff);
}
.moment.reverse {
  --way: 1;
}
/* The picture steps back for a moment, so that the band stands in front of it. */
.moment__flash {
  position: absolute;
  inset: 0;
  background: #04070b;
  animation: moment-dim var(--hold) linear both;
}
.moment__band {
  position: absolute;
  top: 372px;
  right: -160px;
  left: -160px;
  height: 300px;
  animation: moment-band var(--hold) both;
}
.moment__band::before,
.moment__band i {
  position: absolute;
  inset: 0;
  background: var(--kit);
  content: '';
  transform: skewX(-12deg);
}
/* A hard second edge runs ahead of the band. */
.moment__band::before {
  background: #fff;
  transform: skewX(-12deg) translateX(calc(var(--way) * -26px)) scaleY(1.06);
}
.moment__text {
  position: absolute;
  top: 372px;
  right: 150px;
  left: 150px;
  height: 300px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 60px;
  animation: moment-text var(--hold) both;
}
.moment__who {
  min-width: 0;
  display: grid;
  gap: 22px;
}
.moment p {
  display: flex;
  align-items: center;
  gap: 24px;
  margin: 0;
  font-size: 46px;
  white-space: nowrap;
}
.moment strong {
  font-size: 58px;
  font-weight: 840;
}
.moment p span {
  font-weight: 620;
}
.moment p b {
  margin-right: 12px;
  font-weight: 860;
}
.moment em {
  padding: 5px 18px;
  background: var(--ink);
  color: var(--kit);
  font-size: 38px;
  font-style: normal;
  font-weight: 840;
  transform: skewX(-8deg);
}
.moment__score {
  display: flex;
  flex: none;
  align-items: center;
  gap: 34px;
  font-variant-numeric: tabular-nums;
}
.moment__score > b {
  position: relative;
  min-width: 150px;
  height: 230px;
  display: grid;
  overflow: hidden;
  place-items: center;
  font-size: 150px;
  font-weight: 700;
  opacity: 0.66;
}
.moment__score > .own {
  min-width: 220px;
  font-size: 232px;
  font-weight: 880;
  opacity: 1;
}
.moment__score span {
  grid-area: 1 / 1;
  line-height: 1;
}
.moment__score > i {
  width: 34px;
  height: 10px;
  background: currentColor;
  opacity: 0.66;
}
.turn-enter-active {
  transition: transform 420ms cubic-bezier(0.18, 1.5, 0.4, 1);
}
.turn-leave-active {
  transition: transform 180ms cubic-bezier(0.5, 0, 0.9, 0.4);
}
.turn-enter-from {
  transform: translateY(105%);
}
.turn-leave-to {
  transform: translateY(-105%);
}
@keyframes moment-dim {
  0%,
  100% {
    opacity: 0;
  }
  14%,
  80% {
    opacity: 0.42;
  }
}
@keyframes moment-band {
  0% {
    transform: translateX(calc(var(--way) * 112%));
    animation-timing-function: cubic-bezier(0.12, 0.9, 0.2, 1);
  }
  15% {
    transform: none;
  }
  82% {
    transform: none;
    animation-timing-function: cubic-bezier(0.7, 0, 0.9, 0.3);
  }
  100% {
    transform: translateX(calc(var(--way) * -112%));
  }
}
@keyframes moment-text {
  0%,
  7% {
    opacity: 0;
    transform: translateX(calc(var(--way) * 90px)) scale(1.18);
    animation-timing-function: cubic-bezier(0.12, 0.9, 0.2, 1);
  }
  19% {
    opacity: 1;
    transform: none;
  }
  80% {
    opacity: 1;
    /* It drifts on a little: nothing on the screen ever stands quite still. */
    transform: translateX(calc(var(--way) * -26px));
    animation-timing-function: cubic-bezier(0.7, 0, 0.9, 0.3);
  }
  92%,
  100% {
    opacity: 0;
    transform: translateX(calc(var(--way) * -240px));
  }
}
@media (prefers-reduced-motion: reduce) {
  .moment__band,
  .moment__text {
    animation: moment-dim var(--hold) linear both;
  }
  .moment__band {
    animation-name: none;
  }
  .moment__text {
    animation-name: none;
  }
}
</style>
