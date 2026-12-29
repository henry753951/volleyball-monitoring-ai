<script setup lang="ts">
import { computed } from 'vue'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { BOARD } from '~/lib/stage/stageMotion'
import { fraction } from '~/utils/scout/scoutDisplay'
import {
  distributionView,
  type DistributionScene,
  attackersView,
  connectionsView,
  type AttackersScene,
  type ConnectionsScene,
} from '~/utils/stage/stageDistribution'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: ConnectionsScene | AttackersScene | DistributionScene
  still?: boolean
}>()

const passes = computed(() => props.scene.kind === 'distribution')
const title = computed(
  () =>
    ({ distribution: '舉球分配', connections: '接發路徑', attackers: '攻擊重心' })[
      props.scene.kind
    ],
)
const chains = computed(() => props.scene.kind === 'connections')
const teams = computed(() => {
  const { scene, match, analytics } = props
  if (scene.kind === 'distribution') return distributionView(scene, match, analytics)
  return scene.kind === 'connections'
    ? connectionsView(scene, match, analytics)
    : attackersView(scene, match, analytics)
})
function player(label: string) {
  const jersey = /^#(\S+)(?:\s+|$)/.exec(label)
  return { number: jersey?.[1] ?? '', name: label.slice(jersey?.[0].length ?? 0) }
}
// The three contacts stay directly over the centre of their 206 px columns.
// The ball and its trace share the very same curve and motion clock.
const flight = computed(() =>
  passes.value ? 'M224 38 Q309 -6 394 38' : 'M103 54 Q206 -11 309 47 Q412 -13 515 36',
)
</script>

<template>
  <section class="stories" :aria-label="title" :class="{ still, 'distribution-picture': passes }">
    <header>
      <h1>{{ title }}</h1>
      <span>接發後第一波</span>
    </header>
    <div class="comparison">
      <section v-for="team in teams" :key="team.side" :class="team.side">
        <h2>
          <StageFit :text="team.name" :size="56" :width="500" :weight="740" :widest="104" />
          <small v-if="team.stats?.known"
            >{{ passes ? '舉球配對' : chains ? '完整組合' : '攻擊' }}
            {{ team.stats.known }} 次</small
          >
        </h2>
        <template v-if="team.rows.length">
          <div class="legend" :class="{ chains, passes }">
            <template v-if="chains"> <span>接發</span><span>舉球</span><span>攻擊</span> </template>
            <template v-else-if="passes"><span>舉球者</span><span>傳給</span></template>
            <span v-else>攻擊手</span>
            <span>{{ passes ? '分配占比' : '占比' }}</span>
          </div>
          <ol>
            <li
              v-for="(row, index) in team.rows"
              class="row"
              :class="{ pass: passes }"
              :key="index"
              :style="{ '--i': index }"
            >
              <div v-if="'receiver' in row || 'target' in row" class="chain">
                <div class="flight" aria-hidden="true">
                  <svg viewBox="0 0 618 76">
                    <path class="trace" :d="flight" pathLength="1" />
                    <circle :cx="passes ? 224 : 103" :cy="passes ? 38 : 54" r="7" />
                    <circle v-if="!passes" cx="309" cy="47" r="7" />
                  </svg>
                  <svg
                    class="ball"
                    viewBox="-14 -14 28 28"
                    :style="{ offsetPath: 'path(&quot;' + flight + '&quot;)' }"
                  >
                    <circle r="13" fill="#fcfbef" />
                    <path
                      d="M0 -13 Q-6 -7 -3 1 Q3 4 11 7 M-3 1 Q-4 7 -6 11 M4 -12 Q0 -8 0 -2 Q5 1 13 2 M-12 -4 Q-7 0 -8 9"
                    />
                  </svg>
                </div>
                <div
                  v-for="(person, i) in ('target' in row
                    ? [row.setter, row.target]
                    : [row.receiver, row.setter, row.attacker]
                  ).map(player)"
                  :key="i"
                  class="actor"
                >
                  <StageFit
                    v-if="person.number"
                    class="number"
                    :text="person.number"
                    :size="76"
                    :width="184"
                    :weight="800"
                    :widest="96"
                  />
                  <StageFit
                    v-if="person.name"
                    :text="person.name"
                    :size="person.number ? 32 : 46"
                    :width="passes ? 275 : 194"
                    :weight="660"
                    :widest="104"
                  />
                </div>
              </div>
              <div v-else class="attack">
                <StageFit
                  v-if="player(row.attacker).number"
                  class="number"
                  :text="player(row.attacker).number"
                  :size="124"
                  :width="162"
                  :weight="820"
                  :widest="94"
                />
                <div class="pair">
                  <StageFit
                    v-if="player(row.attacker).name"
                    :text="player(row.attacker).name"
                    :size="52"
                    :width="402"
                    :weight="740"
                    :widest="104"
                  />
                  <StageFit
                    v-if="row.setter && row.setterCount"
                    class="setter"
                    :text="'主要舉球　' + row.setter + '　' + row.setterCount + ' 次'"
                    :size="30"
                    :width="402"
                    :weight="580"
                    :widest="104"
                  />
                </div>
                <i aria-hidden="true" :style="{ '--share': row.ratio }" />
              </div>
              <div class="share">
                <strong>
                  <template v-if="still">{{ fraction(row.ratio) }}</template>
                  <BitsCountUp
                    v-else
                    :to="Math.round(row.ratio * 1000) / 10"
                    suffix="%"
                    :delay="BOARD.inDelay + index * BOARD.step"
                    :duration="BOARD.count"
                  />
                </strong>
                <span
                  >{{ row.count
                  }}<template v-if="'choices' in row"> / {{ row.choices }}</template> 次</span
                >
              </div>
            </li>
          </ol>
        </template>
        <p v-else class="empty">
          {{ passes ? '尚無舉球配對' : chains ? '尚無完整組合' : '尚無攻擊紀錄' }}
        </p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.stories {
  position: absolute;
  inset: 84px 110px 72px;
  color: var(--chalk);
  line-height: 1;
}
header,
h2 {
  display: flex;
  align-items: baseline;
  gap: 30px;
}
h1,
h2,
p,
ol {
  margin: 0;
  padding: 0;
}
h1 {
  font-size: 70px;
  font-weight: 760;
}
header {
  animation: lift var(--board-in) both;
}
header span,
.legend,
.share > span,
.empty,
.setter {
  color: #c3cad3;
  font-size: 32px;
  font-weight: 580;
}
.comparison {
  display: grid;
  grid-template-columns: 810px 810px;
  gap: 80px;
  margin-top: 52px;
}
.home {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
h2 {
  justify-content: space-between;
  align-items: center;
  padding-inline: 28px;
  height: 92px;
  background: var(--kit);
  color: var(--kit-ink);
  animation: open var(--plate) both;
}
h2 small {
  font-size: 30px;
  font-weight: 660;
  white-space: nowrap;
}
.legend {
  height: 76px;
  display: grid;
  grid-template-columns: 618px 192px;
  align-items: center;
  font-size: 28px;
  animation: lift var(--board-in) var(--board-delay) both;
}
.legend.chains {
  grid-template-columns: repeat(3, 206px) 192px;
  text-align: center;
}
.legend span:last-child {
  text-align: right;
}
ol {
  list-style: none;
}
li {
  --delay: calc(var(--board-delay) + var(--i) * var(--board-step));
  position: relative;
  display: grid;
  grid-template-columns: 618px 192px;
  align-items: center;
  height: 208px;
  box-sizing: border-box;
  border-top: 2px solid #ffffff30;
  animation: lift var(--board-in) var(--delay) both;
}
.legend.passes {
  grid-template-columns: 309px 309px 192px;
  text-align: center;
}
li.pass {
  height: 156px;
}
.pass .chain {
  position: relative;
  grid-template-columns: 309px 309px;
}
.pass .flight {
  position: absolute;
  top: 0;
  left: 0;
  width: 618px;
}
.pass .actor {
  min-height: 128px;
}
.chain {
  display: grid;
  grid-template-columns: repeat(3, 206px);
  align-content: center;
}
.flight {
  position: relative;
  grid-column: 1 / -1;
  height: 76px;
  fill: var(--kit);
}
.trace {
  fill: none;
  stroke: var(--kit);
  stroke-width: 5;
  stroke-linecap: round;
  stroke-dasharray: 1 1;
  animation: draw var(--board-draw) var(--delay) both;
}
.ball {
  position: absolute;
  inset: 0 auto auto 0;
  width: 30px;
  height: 30px;
  offset-anchor: center;
  offset-rotate: 0deg;
  offset-distance: 100%;
  animation: volley var(--board-draw) var(--delay) both;
}
.ball path {
  fill: none;
  stroke: #182843;
  stroke-width: 1.6;
}
.actor,
.share,
.pair {
  display: grid;
  align-content: center;
  gap: 8px;
}
.actor {
  min-height: 116px;
  justify-items: center;
}
.share {
  text-align: right;
  gap: 14px;
}
.share strong {
  font-size: 54px;
  font-stretch: 90%;
  font-weight: 800;
  white-space: nowrap;
}
.attack {
  display: flex;
  align-items: center;
  gap: 30px;
}
.attack .number {
  width: 162px;
  text-align: center;
  animation: lift var(--plate) var(--delay) both;
}
.pair {
  gap: 18px;
}
.setter {
  animation: open var(--plate) calc(var(--delay) + var(--board-step)) both;
}
.attack i {
  position: absolute;
  top: -2px;
  left: 0;
  width: calc(100% * var(--share));
  height: 7px;
  background: var(--kit);
  transform-origin: left center;
  animation: grow var(--board-draw) var(--delay) both;
}
.empty {
  margin: 100px 0;
  text-align: center;
}
.stories.still * {
  animation: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .stories * {
    animation: none !important;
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
@keyframes lift {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
@keyframes draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes volley {
  from {
    offset-distance: 0%;
    transform: rotate(-180deg);
  }
  to {
    offset-distance: 100%;
    transform: rotate(0);
  }
}
@keyframes grow {
  from {
    transform: scaleX(0);
  }
}
</style>
