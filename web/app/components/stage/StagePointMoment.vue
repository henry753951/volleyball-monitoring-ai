<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { stakeOf, type Side } from '~/utils/stage/stageHighlights'
import type { StageScore } from '~/utils/stage/stagePresentation'
import type { PointHero } from '~/utils/replay/pointPlay'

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
  /** This rally is part of the best-of reel. */
  kept?: boolean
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
      <em v-if="worth" class="moment__worth">{{ worth }}</em>
      <div class="moment__who">
        <StageFit :text="score[winner].team.name" :size="112" :width="1000" :weight="860" />
        <p>
          <strong>{{ hero?.words ?? '得分' }}</strong>
          <template v-if="hero?.player">
            <b>{{ hero.player.jersey }}</b>
            <StageFit :text="hero.player.name" :size="44" :width="560" :weight="640" />
          </template>
        </p>
      </div>
      <!-- Like a camera that was running: the light blinks, and the clip is put away. -->
      <div v-if="kept" class="moment__kept">
        <i /><svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2.2l3 6.3 6.9.9-5 4.8 1.2 6.8L12 17.7 5.9 21l1.2-6.8-5-4.8 6.9-.9z" /></svg
        ><span>收進精彩回顧</span>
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
  top: 420px;
  right: -160px;
  left: -160px;
  height: 240px;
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
  top: 420px;
  right: 130px;
  left: 130px;
  height: 240px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 60px;
  animation: moment-text var(--hold) both;
}
.moment__who {
  min-width: 0;
  display: grid;
  gap: 20px;
}
.moment p {
  display: flex;
  align-items: center;
  margin: 0;
  font-size: 44px;
  line-height: 1;
  white-space: nowrap;
}
.moment strong {
  margin-right: 26px;
  font-weight: 820;
}
.moment p b {
  margin-right: 14px;
  font-weight: 860;
}
/* What the point was worth sits on the band like a tab, where neither name nor score can reach. */
.moment__worth {
  position: absolute;
  bottom: 100%;
  left: 0;
  padding: 10px 30px 8px;
  background: #fff;
  color: #0b0d10;
  font-size: 46px;
  font-style: normal;
  font-weight: 860;
  line-height: 1.2;
  white-space: nowrap;
  transform: skewX(-12deg);
}
.moment__kept {
  position: absolute;
  top: 100%;
  right: 0;
  height: 70px;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 30px 0 24px;
  background: #0b0d10;
  color: #fff;
  font-size: 38px;
  font-weight: 720;
  line-height: 1;
  white-space: nowrap;
  animation: kept-in 0.46s 0.62s cubic-bezier(0.16, 1, 0.3, 1) backwards;
}
/* First the red light of a camera, then the star of the reel in its place. */
.moment__kept i,
.moment__kept svg {
  width: 40px;
  height: 40px;
}
.moment__kept i {
  position: absolute;
  box-sizing: border-box;
  border: 9px solid #0b0d10;
  border-radius: 50%;
  background: #ff3b4e;
  animation: kept-light 0.62s 0.62s linear both;
}
.moment__kept svg {
  fill: #f7cf47;
  animation: kept-star 0.5s 1.2s cubic-bezier(0.18, 1.6, 0.4, 1) backwards;
}
@keyframes kept-in {
  from {
    clip-path: inset(0 0 100% 0);
    transform: translateY(-30px);
  }
  to {
    clip-path: inset(0);
  }
}
@keyframes kept-light {
  0%,
  45%,
  90% {
    opacity: 1;
  }
  25%,
  70%,
  100% {
    opacity: 0.1;
  }
  to {
    opacity: 0;
  }
}
@keyframes kept-star {
  from {
    opacity: 0;
    transform: scale(0.2) rotate(-140deg);
  }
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
  height: 200px;
  display: grid;
  overflow: hidden;
  place-items: center;
  font-size: 128px;
  font-weight: 700;
  opacity: 0.66;
}
.moment__score > .own {
  min-width: 250px;
  font-size: 200px;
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
