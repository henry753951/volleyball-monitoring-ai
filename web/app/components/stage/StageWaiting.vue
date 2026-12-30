<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import { aboutSeconds, useWorkClock } from '~/composables/coach/useWorkClock'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import type { RallyStory } from '~/utils/match/rallyStory'
import { agoWords, comingNext } from '~/utils/director/programme'
import { stageScore, stageSets } from '~/utils/stage/stagePresentation'

/**
 * Between two rallies of the automatic programme: the score after the one that was shown last, how
 * old it is, and what comes next.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  shownId: string | null
  live: boolean
  still?: boolean
}>()
const SIDES = ['home', 'away'] as const
const rally = computed(() => props.match.rallies.find(item => item.id === props.shownId) ?? null)
const score = computed(() => stageScore(props.match, rally.value))
const before = computed(() =>
  stageSets(props.match).filter(set => set.winner && set.number < (score.value?.setNumber ?? 1)),
)
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 5_000)
const ago = computed(() => (props.live ? agoWords(rally.value, now.value) : ''))
const coming = computed(() => comingNext(props.match, props.shownId, props.live))
const clock = useWorkClock(() =>
  props.match.rallies.map(item => ({ rallyId: item.id, work: item.work ?? null }) as RallyStory),
)
const left = computed(() => (coming.value.rallyId ? clock.left(coming.value.rallyId) : null))
const done = computed(() => (coming.value.rallyId ? clock.done(coming.value.rallyId) : null))
</script>

<template>
  <div v-if="score" class="waiting" :class="{ still }">
    <section v-for="side in SIDES" :key="side" :class="side">
      <StagePlane :name="score[side].team.name" :side="side" />
      <StageFit
        :text="score[side].team.name"
        :size="104"
        :width="640"
        :weight="780"
        :widest="108"
      />
      <Transition name="point" mode="out-in"
        ><b :key="score[side].points">{{ score[side].points }}</b></Transition
      >
    </section>
    <div class="middle">
      <strong>第 {{ score.setNumber }} 局</strong>
      <span v-for="set in before" :key="set.number"
        ><i :class="{ won: set.winner === 'home' }">{{ set.home }}</i
        ><i :class="{ won: set.winner === 'away' }">{{ set.away }}</i></span
      >
    </div>
    <footer>
      <p>
        <template v-if="rally"
          >第 {{ rally.display_ordinal }} 球後的比分<em v-if="ago">{{ ago }}</em></template
        >
      </p>
      <p class="next">
        <strong>{{ coming.head }}</strong
        ><span v-if="coming.step">{{ coming.step }}</span
        ><em v-if="left !== null">{{ aboutSeconds(left) }}</em>
      </p>
      <u v-if="done !== null" :style="{ transform: `scaleX(${done})` }" />
    </footer>
  </div>
</template>

<style scoped>
.waiting {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #0b0d10;
  color: var(--chalk);
}
section {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  top: 0;
  bottom: 150px;
  left: 0;
  width: 1010px;
  box-sizing: border-box;
  padding: 96px 200px 0 110px;
  isolation: isolate;
  color: var(--kit-ink);
  clip-path: polygon(0 0, 100% 0, calc(100% - 140px) 100%, 0 100%);
  animation: from-left var(--plate) both;
}
section.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
  right: 0;
  left: auto;
  padding: 96px 110px 0 200px;
  text-align: right;
  clip-path: polygon(140px 0, 100% 0, 100% 100%, 0 100%);
  animation-name: from-right;
}
section .fit {
  width: 640px;
}
.away .fit {
  margin-left: auto;
}
section b {
  display: block;
  margin-top: 56px;
  font-size: 480px;
  font-stretch: 84%;
  font-weight: 860;
  letter-spacing: -0.02em;
  line-height: 0.86;
}
.middle {
  position: absolute;
  top: 0;
  left: 50%;
  display: grid;
  background: #0b0d10;
  font-size: 40px;
  text-align: center;
  transform: translateX(-50%);
}
.middle > * {
  padding: 20px 34px;
}
.middle strong {
  font-weight: 720;
}
.middle span {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  border-top: 2px solid #ffffff1f;
}
i,
em {
  font-style: normal;
}
.middle i {
  color: #ffffff8c;
  font-weight: 600;
}
.middle .won {
  color: var(--chalk);
  font-weight: 800;
}
footer {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 150px;
  display: flex;
  box-sizing: border-box;
  align-items: center;
  justify-content: space-between;
  padding: 0 110px;
  background: #0b0d10;
  font-size: 38px;
}
p {
  display: flex;
  align-items: baseline;
  gap: 24px;
  margin: 0;
  color: #dfe4ea;
}
em {
  color: #aeb7c1;
}
.next strong {
  color: var(--chalk);
  font-size: 46px;
  font-weight: 760;
}
u {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 8px;
  background: var(--chalk);
  transform-origin: left;
  transition: transform 1s linear;
}
.point-enter-active,
.point-leave-active {
  transition:
    transform 0.3s var(--ease-out),
    opacity 0.2s linear;
}
.point-enter-from {
  opacity: 0;
  transform: translateY(60px);
}
.point-leave-to {
  opacity: 0;
  transform: translateY(-60px);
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
.still *,
.still :deep(*) {
  animation: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .waiting * {
    animation: none;
    transition: none;
  }
}
</style>
