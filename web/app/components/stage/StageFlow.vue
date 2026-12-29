<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { rallyStories, setLead } from '~/utils/match/rallyStory'
import { stageTeams } from '~/utils/stage/stagePresentation'

/**
 * How a set went: whose colour is on top leads, and the higher it stands the larger the lead. Only
 * what decided the set is written on it: the largest lead of each team and the longest run.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  setNumber: number | null
}>()
const SIDES = ['home', 'away'] as const
const teams = computed(() => stageTeams(props.match))
const all = computed(() => rallyStories(props.match, props.analytics))
const number = computed(() =>
  all.value.some(story => story.setNumber === props.setNumber)
    ? props.setNumber
    : (all.value.at(-1)?.setNumber ?? 1),
)
const stories = computed(() => all.value.filter(story => story.setNumber === number.value))
const flow = computed(() => setLead(stories.value))
const last = computed(() => stories.value.at(-1))
/** Shares of the width, kept off the edges so that a word is never cut. */
const across = (at: number) =>
  Math.min(88, Math.max(12, ((at + 0.5) / Math.max(1, stories.value.length)) * 100))
</script>

<template>
  <div v-if="teams" class="flow">
    <h1>第 {{ number }} 局走勢</h1>
    <div v-for="side in SIDES" :key="side" class="flow__team" :class="side">
      <StageFit :text="teams[side].name" :size="54" :width="380" :weight="720" :widest="104" />
      <b>{{ last?.[side] ?? 0 }}</b>
    </div>
    <div class="flow__chart" :style="{ '--n': flow.steps.length }">
      <span class="flow__says home">{{ teams.home.name }} 領先</span>
      <span class="flow__says away">{{ teams.away.name }} 領先</span>
      <i
        v-for="(step, index) in flow.steps"
        :key="step.rallyId"
        :class="step.lead > 0 ? 'home' : step.lead < 0 ? 'away' : 'level'"
        :style="{ '--i': index, '--by': Math.abs(step.lead) / flow.scale }"
      />
      <template v-for="side in SIDES" :key="side">
        <p
          v-if="flow.most[side]"
          class="flow__most"
          :class="side"
          :style="{
            left: `${across(flow.most[side]!.at)}%`,
            '--by': flow.most[side]!.by / flow.scale,
          }"
        >
          最多領先 {{ flow.most[side]!.by }} 分
        </p>
      </template>
    </div>
    <p
      v-if="flow.run"
      class="flow__run"
      :class="flow.run.side"
      :style="{ '--from': flow.run.from, '--to': flow.run.to + 1, '--n': flow.steps.length }"
    >
      <i /><span :style="{ left: `${across((flow.run.from + flow.run.to) / 2)}%` }"
        ><b>{{ teams[flow.run.side].name }}</b
        >連得 {{ flow.run.points }} 分</span
      >
    </p>
  </div>
</template>

<style scoped>
.flow {
  position: absolute;
  inset: 0;
}
.flow h1 {
  position: absolute;
  top: 84px;
  left: 110px;
  margin: 0;
  font-size: 64px;
  font-weight: 740;
  line-height: 1.1;
}
.home {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.flow__team {
  position: absolute;
  left: 110px;
  width: 500px;
  height: 104px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  padding: 0 0 0 28px;
  background: var(--kit);
  color: var(--kit-ink);
  animation: open var(--plate) both;
}
/* Each team beside its own half of the drawing. */
.flow__team.home {
  top: 372px;
}
.flow__team.away {
  top: 684px;
}
.flow__team b {
  width: 130px;
  height: 100%;
  display: grid;
  place-items: center;
  background: #0b0d10;
  color: #fff;
  font-size: 78px;
  font-stretch: 92%;
  font-weight: 780;
}
.flow__chart {
  position: absolute;
  top: 270px;
  right: 110px;
  left: 670px;
  height: 620px;
  display: flex;
}
.flow__chart::before {
  position: absolute;
  z-index: 1;
  top: calc(50% - 2px);
  right: 0;
  left: 0;
  height: 4px;
  background: #fff;
  content: '';
}
.flow__chart > i {
  position: relative;
  flex: 1;
}
/* Without gaps, so the points become one shape. */
.flow__chart > i::after {
  position: absolute;
  right: -1px;
  left: 0;
  height: calc(var(--by) * 42%);
  background: var(--kit);
  animation: grow 0.35s calc(0.15s + var(--i) * 20ms) both;
  content: '';
}
.flow__chart > i.home::after {
  bottom: 50%;
  transform-origin: 50% 100%;
}
.flow__chart > i.away::after {
  top: 50%;
  transform-origin: 50% 0;
}
.flow__says {
  position: absolute;
  left: 0;
  color: #c3cad3;
  font-size: 28px;
  font-weight: 640;
}
.flow__says.home {
  top: -6px;
}
.flow__says.away {
  bottom: -6px;
}
.flow__most {
  position: absolute;
  margin: 0;
  font-size: 40px;
  font-weight: 740;
  line-height: 1;
  white-space: nowrap;
  transform: translateX(-50%);
  animation: show 0.3s 1s both;
}
.flow__most.home {
  bottom: calc(50% + var(--by) * 42% + 14px);
}
.flow__most.away {
  top: calc(50% + var(--by) * 42% + 14px);
}
.flow__run {
  position: absolute;
  top: 916px;
  right: 110px;
  left: 670px;
  height: 90px;
  margin: 0;
  animation: show 0.3s 1.2s both;
}
.flow__run i {
  position: absolute;
  top: 0;
  right: calc((1 - var(--to) / var(--n)) * 100%);
  left: calc(var(--from) / var(--n) * 100%);
  height: 10px;
  background: var(--kit);
}
.flow__run span {
  position: absolute;
  top: 24px;
  display: flex;
  background: #0b0d10;
  font-size: 34px;
  font-weight: 680;
  line-height: 56px;
  padding-right: 20px;
  white-space: nowrap;
  transform: translateX(-50%);
}
.flow__run b {
  margin-right: 18px;
  padding: 0 20px;
  background: var(--kit);
  color: var(--kit-ink);
}
@keyframes grow {
  from {
    transform: scaleY(0);
  }
}
@keyframes show {
  from {
    opacity: 0;
  }
}
@keyframes open {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
</style>
