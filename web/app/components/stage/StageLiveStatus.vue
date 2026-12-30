<script setup lang="ts">
import { aboutSeconds, useWorkClock } from '~/composables/coach/useWorkClock'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { liveState } from '~/utils/director/programme'
import type { RallyStory } from '~/utils/match/rallyStory'

/**
 * On the live picture there is no score: it would be that of a rally that is over. This says that it
 * is live, what happens on the court, and what the system is working on.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  shown: boolean
  /** Seconds that the picture is behind the hall. */
  delayS: number | null
  corner: 'left' | 'right'
}>()
const state = computed(() => liveState(props.match))
const clock = useWorkClock(() =>
  props.match.rallies.map(rally => ({ rallyId: rally.id, work: rally.work ?? null }) as RallyStory),
)
const left = computed(() => (state.value.rallyId ? clock.left(state.value.rallyId) : null))
const done = computed(() => (state.value.rallyId ? clock.done(state.value.rallyId) : null))
</script>

<template>
  <Transition name="plate">
    <div v-if="shown" class="now" :class="[corner, { played: match.in_play }]" role="status">
      <b
        ><i />直播<small v-if="delayS !== null" class="late"
          >慢 {{ Math.round(delayS) }} 秒</small
        ></b
      >
      <Transition name="turn" mode="out-in"
        ><span v-if="state.now" :key="state.now">{{ state.now }}</span></Transition
      >
      <Transition name="slide">
        <small v-if="state.work">
          {{ state.work }}<em v-if="left !== null">{{ aboutSeconds(left) }}</em>
          <u v-if="done !== null" :style="{ transform: `scaleX(${done})` }" />
        </small>
      </Transition>
    </div>
  </Transition>
</template>

<style scoped>
.now {
  position: absolute;
  top: 60px;
  left: 60px;
  display: grid;
  grid-template-columns: auto auto;
  color: var(--chalk);
  font-size: 34px;
  line-height: 1;
}
.now.right {
  right: 60px;
  left: auto;
}
b,
span {
  height: 66px;
  display: flex;
  align-items: center;
  padding: 0 24px;
}
b {
  gap: 14px;
  background: var(--onair, #e8121c);
  font-weight: 780;
}
b i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: currentColor;
}
.played b i {
  animation: beat 1.1s ease-in-out infinite;
}
span {
  background: #0b0d10e6;
  font-weight: 640;
}
b .late {
  font-size: 24px;
  font-weight: 560;
}
.now > small {
  position: relative;
  height: 50px;
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: space-between;
  gap: 30px;
  padding: 0 24px;
  overflow: hidden;
  background: #0b0d10b8;
  color: #dfe4ea;
  font-size: 26px;
  font-weight: 560;
}
em {
  color: #c3cad3;
  font-style: normal;
}
u {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 4px;
  background: var(--chalk);
  transform-origin: left;
  transition: transform 1s linear;
}
@keyframes beat {
  50% {
    opacity: 0.25;
  }
}
.plate-enter-active {
  animation: open var(--plate) both;
}
.plate-leave-active {
  transition: opacity var(--plate-out);
}
.plate-leave-to {
  opacity: 0;
}
.turn-enter-active,
.turn-leave-active {
  transition:
    transform 0.22s var(--ease-out),
    color 0.22s linear;
}
.turn-enter-from {
  color: transparent;
}
.turn-leave-to {
  color: transparent;
}
.slide-enter-active,
.slide-leave-active {
  transition:
    clip-path 0.32s var(--ease-out),
    transform 0.32s var(--ease-out);
}
.slide-enter-from,
.slide-leave-to {
  clip-path: inset(0 0 100% 0);
  transform: translateY(-14px);
}
@keyframes open {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .now * {
    animation: none;
    transition: none;
  }
}
</style>
