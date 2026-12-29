<script setup lang="ts">
import { computed, inject } from 'vue'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { STAGE_JUMP } from '~/lib/stage/stageLink'
import { rallyStories, setLead } from '~/utils/match/rallyStory'
import { stageTeams } from '~/utils/stage/stagePresentation'

/**
 * How a set went, as a race: both teams climb with every point, whoever is higher leads, and what
 * lies between them is the lead. What decided the set is written where it happened.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  setNumber: number | null
  still?: boolean
}>()
const SIDES = ['home', 'away'] as const
type Side = (typeof SIDES)[number]
/** The drawing in the pixels of the big screen. */
const [LEFT, RIGHT, TOP, BOTTOM] = [180, 1400, 236, 940]
/** Two plates one above the other. */
const PLATE = 132
const jump = inject(STAGE_JUMP, null)
const teams = computed(() => stageTeams(props.match))
const all = computed(() => rallyStories(props.match, props.analytics))
const number = computed(() =>
  all.value.some(story => story.setNumber === props.setNumber)
    ? props.setNumber
    : (all.value.at(-1)?.setNumber ?? 1),
)
const stories = computed(() => all.value.filter(story => story.setNumber === number.value))
const flow = computed(() => setLead(stories.value))
/** The score before the first rally and after each one. */
const scores = computed(() => [
  { home: 0, away: 0 },
  ...stories.value.map(({ home, away }) => ({ home, away })),
])
const most = computed(() => Math.max(5, ...scores.value.flatMap(({ home, away }) => [home, away])))
const x = (index: number) => LEFT + ((RIGHT - LEFT) * index) / Math.max(1, scores.value.length - 1)
const y = (points: number) => BOTTOM - ((BOTTOM - TOP) * points) / most.value
const line = (side: Side, from = 0, to = scores.value.length - 1) =>
  scores.value
    .slice(from, to + 1)
    .map((score, index) => `${x(from + index).toFixed(1)},${y(score[side]).toFixed(1)}`)
    .join(' ')
/** What lies between the two lines, in the colour of whoever leads there. */
const leads = computed(() =>
  scores.value.slice(1).flatMap((to, index) => {
    const from = scores.value[index]!
    const lead = to.home - to.away || from.home - from.away
    if (!lead) return []
    const at = (i: number, points: number) => `${x(i).toFixed(1)},${y(points).toFixed(1)}`
    return [
      {
        side: lead > 0 ? 'home' : 'away',
        shape: [
          at(index, from.home),
          at(index + 1, to.home),
          at(index + 1, to.away),
          at(index, from.away),
        ].join(' '),
      },
    ]
  }),
)
const grid = computed(() =>
  Array.from({ length: Math.floor(most.value / 5) + 1 }, (_, index) => index * 5),
)
/** The end of each line; two close ones make room for each other. */
const ends = computed(() => {
  const last = scores.value.at(-1)!
  const place = { home: y(last.home), away: y(last.away) }
  const [upper, lower] = place.home <= place.away ? SIDES : (['away', 'home'] as const)
  const missing = PLATE - (place[lower] - place[upper])
  if (missing > 0) {
    place[upper] -= missing / 2
    place[lower] += missing / 2
  }
  const over = place[lower] + PLATE / 2 - 1010
  if (over > 0) for (const side of SIDES) place[side] -= over
  return place
})
const run = computed(() => {
  const found = flow.value.run
  if (!found) return null
  const [from, to] = [found.from, found.to + 1]
  const { side } = found
  const other = side === 'home' ? 'away' : 'home'
  const [before, after] = [scores.value[from]!, scores.value[to]!]
  // On the free side of the line: above whoever is higher, below whoever is lower.
  const above = after[side] + before[side] >= after[other] + before[other]
  return {
    side,
    points: found.points,
    rally: { kind: 'rally', rallyId: stories.value[from]!.rallyId } as const,
    line: line(side, from, to),
    score: `${before.home}：${before.away} → ${after.home}：${after.away}`,
    above,
    x: Math.min(RIGHT - 190, Math.max(LEFT + 190, x((from + to) / 2) + (above ? -150 : 150))),
    y: y((before[side] + after[side]) / 2) + (above ? -96 : 44),
  }
})
const gap = computed(() => {
  const { home, away } = flow.value.most
  const largest = (home?.by ?? 0) >= (away?.by ?? 0) ? home : away
  if (!largest || largest.by < 3) return null
  const score = scores.value[largest.at + 1]
  if (!score) return null
  const [high, low] = [
    y(Math.max(score.home, score.away)),
    y(Math.min(score.home, score.away)),
  ] as const
  return { by: largest.by, x: x(largest.at + 1), high, low }
})
</script>

<template>
  <div v-if="teams" class="flow" :class="{ still }">
    <header>
      <h1>第 {{ number }} 局走勢</h1>
    </header>
    <svg viewBox="0 0 1920 1080" aria-hidden="true">
      <g v-for="points in grid" :key="points" class="grid">
        <line :x1="LEFT" :x2="RIGHT" :y1="y(points)" :y2="y(points)" />
        <text :x="LEFT - 26" :y="y(points) + 10">{{ points }}</text>
      </g>
      <g class="drawn">
        <polygon
          v-for="(lead, index) in leads"
          :key="index"
          class="lead"
          :class="lead.side"
          :points="lead.shape"
        />
        <g v-if="gap" class="gap">
          <line :x1="gap.x" :x2="gap.x" :y1="gap.high + 12" :y2="gap.low - 12" />
        </g>
        <polyline
          v-for="side in SIDES"
          :key="side"
          class="line"
          :class="side"
          :points="line(side)"
        />
        <polyline v-if="run" class="run" :points="run.line" />
      </g>
      <!-- On the desk every point of the set can be asked for. -->
      <template v-if="jump">
        <rect
          v-for="(story, index) in stories"
          :key="story.rallyId"
          class="point"
          :x="x(index)"
          :y="TOP - 20"
          :width="x(index + 1) - x(index)"
          :height="BOTTOM - TOP + 40"
          @click="jump({ kind: 'rally', rallyId: story.rallyId })"
        >
          <title>第 {{ story.ordinal }} 球　{{ story.home }}：{{ story.away }}</title>
        </rect>
      </template>
    </svg>
    <p
      v-if="gap"
      class="gap__word"
      :style="{ left: `${gap.x}px`, top: `${(gap.high + gap.low) / 2}px` }"
    >
      最大領先 {{ gap.by }} 分
    </p>
    <p
      v-if="run"
      class="run__word"
      :class="run.side"
      :style="{ left: `${run.x}px`, top: `${run.y}px` }"
    >
      <StageJump class="run__text" :to="run.rally" what="從這一球開始播"
        ><b>連得 {{ run.points }} 分</b><span>{{ run.score }}</span></StageJump
      >
    </p>
    <div
      v-for="side in SIDES"
      :key="side"
      class="end"
      :class="side"
      :style="{ top: `${ends[side] - 59}px` }"
    >
      <StageFit :text="teams[side].name" :size="44" :width="176" :weight="740" :widest="104" />
      <b>{{ scores.at(-1)![side] }}</b>
    </div>
  </div>
</template>

<style scoped>
.flow {
  position: absolute;
  inset: 0;
  color: var(--chalk);
  line-height: 1;
}
header {
  position: absolute;
  top: 74px;
  left: 110px;
  display: flex;
  align-items: baseline;
  gap: 30px;
  animation: show var(--board-in) both;
}
h1,
p {
  margin: 0;
}
h1 {
  font-size: 76px;
  font-weight: 780;
}
svg {
  position: absolute;
  inset: 0;
  width: 1920px;
  height: 1080px;
}
.home {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.grid line {
  stroke: #ffffff1f;
  stroke-width: 2;
}
.grid text {
  fill: #98a2ae;
  font-size: 28px;
  font-weight: 600;
  text-anchor: end;
}
/* The set is played from left to right. */
.drawn {
  animation: play 1.3s 0.2s cubic-bezier(0.4, 0, 0.3, 1) both;
}
.lead {
  fill: var(--kit);
  opacity: 0.3;
}
.line,
.run {
  fill: none;
  stroke: var(--kit);
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 11;
}
.run {
  stroke: #fff;
  stroke-width: 15;
}
.gap line {
  stroke: #fff;
  stroke-dasharray: 3 11;
  stroke-linecap: round;
  stroke-width: 5;
}
.gap__word {
  position: absolute;
  margin-left: -14px;
  padding: 9px 16px;
  background: #0b0d10;
  color: #fff;
  font-size: 32px;
  font-weight: 680;
  white-space: nowrap;
  transform: translate(-100%, -50%);
  animation: show 0.3s 1.35s both;
}
.run__word {
  position: absolute;
  display: grid;
  justify-items: center;
  gap: 10px;
  white-space: nowrap;
  transform: translateX(-50%);
  animation: show 0.3s 1.2s both;
}
.run__text {
  display: grid;
  justify-items: center;
  gap: 10px;
}
.point {
  fill: transparent;
  cursor: pointer;
}
.point:hover {
  fill: #ffffff1c;
}
.run__word b {
  font-size: 50px;
  font-weight: 800;
}
.run__word span {
  color: #dfe4ea;
  font-size: 30px;
  font-weight: 620;
}
.end {
  position: absolute;
  right: 110px;
  width: 386px;
  height: 118px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  padding: 0 32px 0 46px;
  background: var(--kit);
  color: var(--kit-ink);
  clip-path: polygon(18px 0, 100% 0, 100% 100%, 0 100%);
  animation: open var(--plate) 1s both;
}
.end b {
  font-size: 92px;
  font-stretch: 88%;
  font-weight: 840;
}
.still *,
.still :deep(*) {
  animation: none !important;
}
@keyframes play {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
@keyframes show {
  from {
    opacity: 0;
  }
}
@keyframes open {
  from {
    clip-path: polygon(18px 0, 18px 0, 0 100%, 0 100%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .flow *,
  .flow :deep(*) {
    animation: none !important;
  }
}
</style>
