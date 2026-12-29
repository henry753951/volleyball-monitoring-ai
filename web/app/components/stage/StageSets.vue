<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { rallyStories, setLead } from '~/utils/match/rallyStory'
import { stageScore, stageSets, stageTeams } from '~/utils/stage/stagePresentation'

/**
 * The whole match in one line: set after set, point by point, how far one team was ahead of the
 * other. The score of each set stands below its own part.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  still?: boolean
}>()
const SIDES = ['home', 'away'] as const
const teams = computed(() => stageTeams(props.match))
const won = computed(() => stageScore(props.match, null))
const stories = computed(() => rallyStories(props.match, props.analytics))
const sets = computed(() => {
  let before = 0
  return stageSets(props.match)
    .filter(set => set.home + set.away > 0)
    .map(set => {
      const lead = setLead(stories.value.filter(story => story.setNumber === set.number))
      const first = before
      before += lead.steps.length
      return { ...set, ...lead, first }
    })
})
/** The largest lead of each side in any set. */
const most = computed(() => {
  const of = (side: 'home' | 'away') =>
    Math.max(1, ...sets.value.map(set => set.most[side]?.by ?? 0))
  return { home: of('home'), away: of('away') }
})
/** Where level stands: whoever leads more gets more of the height. One scale for all sets. */
const axis = computed(() => {
  const share = most.value.home / (most.value.home + most.value.away)
  return Math.min(0.86, Math.max(0.14, share))
})
const LARGEST_STEP = 0.1
const point = computed(() =>
  Math.min(axis.value / most.value.home, (1 - axis.value) / most.value.away, LARGEST_STEP),
)
const behind = (set: { home: number; away: number }, side: 'home' | 'away') =>
  set[side] < set[side === 'home' ? 'away' : 'home']
</script>

<template>
  <div v-if="teams && won" class="sets" :class="{ still }">
    <header>
      <div v-for="side in SIDES" :key="side" :class="side">
        <StagePlane :name="teams[side].name" :side="side" low />
        <StageFit :text="teams[side].name" :size="84" :width="560" :weight="780" :widest="108" />
        <b>{{ won[side].sets }}</b>
      </div>
      <em>局數</em>
    </header>
    <ol :style="{ '--axis': `${axis * 100}%` }">
      <li v-for="set in sets" :key="set.number" :style="{ '--rallies': set.steps.length }">
        <div class="way">
          <i
            v-for="(step, index) in set.steps"
            :key="step.rallyId"
            :class="step.lead > 0 ? 'home' : step.lead < 0 ? 'away' : 'level'"
            :style="{ '--lead': `${Math.abs(step.lead) * point * 100}%`, '--n': set.first + index }"
          />
        </div>
        <p :style="{ '--n': set.first + set.steps.length }">
          <span v-for="side in SIDES" :key="side" :class="[side, { lost: behind(set, side) }]">{{
            set[side]
          }}</span>
          <StageJump class="set" :to="{ kind: 'flow', setNumber: set.number }" what="看這一局的走勢"
            >第 {{ set.number }} 局</StageJump
          >
        </p>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.sets {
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
header {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 290px;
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
  clip-path: polygon(0 0, 100% 0, calc(100% - 43px) 100%, 0 100%);
  animation: from-left var(--plate) both;
}
header .away {
  right: 0;
  left: auto;
  flex-direction: row-reverse;
  padding: 0 110px 0 150px;
  clip-path: polygon(43px 0, 100% 0, 100% 100%, 0 100%);
  animation-name: from-right;
}
header b {
  font-size: 240px;
  font-stretch: 88%;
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
  font-style: normal;
  font-weight: 700;
  transform: translateX(-50%);
}
ol {
  position: absolute;
  inset: 352px 110px 64px;
  display: flex;
  gap: 44px;
  margin: 0;
  padding: 0;
  list-style: none;
}
/* As wide as it was long. */
li {
  min-width: 190px;
  display: grid;
  flex: var(--rallies) 1 0;
  grid-template-rows: 1fr auto;
}
.way {
  position: relative;
  display: flex;
  gap: 2px;
}
.way::after {
  position: absolute;
  top: calc(var(--axis) - 1px);
  right: 0;
  left: 0;
  height: 3px;
  background: #ffffffb3;
  content: '';
}
.way i {
  position: relative;
  flex: 1;
}
.way i::before {
  position: absolute;
  right: 0;
  left: 0;
  height: var(--lead);
  background: var(--kit, transparent);
  content: '';
  animation: grow 0.4s calc(0.2s + var(--n) * 0.011s) cubic-bezier(0.2, 0.9, 0.2, 1) both;
}
.way .home::before {
  bottom: calc(100% - var(--axis));
  transform-origin: bottom;
}
.way .away::before {
  top: var(--axis);
  transform-origin: top;
}
p {
  display: grid;
  grid-template-columns: auto auto;
  align-items: center;
  justify-content: center;
  gap: 20px 34px;
  margin: 0;
  animation: rise 0.4s calc(0.25s + var(--n) * 0.011s) both;
}
p > :not(.set) {
  position: relative;
  padding-bottom: 10px;
  text-align: center;
  font-size: 104px;
  font-stretch: 88%;
  font-weight: 820;
  line-height: 0.95;
}
/* The colour of the team under its points; beside them a mark was read as a digit. */
p > :not(.set)::before {
  content: '';
  position: absolute;
  right: 8%;
  bottom: 0;
  left: 8%;
  height: 6px;
  background: var(--kit);
}
p .lost {
  color: #ffffff80;
  font-weight: 640;
}
p .set {
  grid-column: 1 / -1;
  color: #c3cad3;
  font-size: 30px;
  font-weight: 600;
  text-align: center;
}
.still *,
.still .way i::before,
.still :deep(*) {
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
@keyframes grow {
  from {
    transform: scaleY(0);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(34px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .sets *,
  .sets .way i::before {
    animation: none !important;
  }
}
</style>
