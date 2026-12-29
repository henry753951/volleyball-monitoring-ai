<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { HIT_COLORS } from '~/utils/replay/hitColors'
import {
  stageLeaders,
  stageMoments,
  unnamedPoints,
  type StageLeader,
} from '~/utils/stage/stageHighlights'
import { stageTeams } from '~/utils/stage/stagePresentation'
import { shortName } from '~/utils/stage/stageText'

/** Who made the points: every point is a piece in the colour of the hit that won it. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  still?: boolean
}>()
const SIDES = ['home', 'away'] as const
const SHOWN = 5
const KINDS = [
  { key: 'spikes', label: '殺球', color: HIT_COLORS.attack },
  { key: 'blocks', label: '攔網', color: HIT_COLORS.block },
  { key: 'aces', label: '發球', color: HIT_COLORS.serve },
] as const
const teams = computed(() => stageTeams(props.match))
const moments = computed(() => (props.analytics ? stageMoments(props.match, props.analytics) : []))
const leaders = computed(() =>
  props.analytics ? stageLeaders(props.match, props.analytics, moments.value) : null,
)
const left = computed(() => unnamedPoints(moments.value))
const unitsOf = (player: StageLeader) =>
  KINDS.flatMap(({ key, color }) => Array.from({ length: player[key] }, () => ({ color })))
</script>

<template>
  <div v-if="teams" class="leaders" :class="{ still }">
    <section v-for="side in SIDES" :key="side" :class="side">
      <template v-for="(player, index) in leaders?.[side].slice(0, SHOWN) ?? []" :key="player.id">
        <div v-if="!index" class="best">
          <StagePlane :name="teams[side].name" :side="side" />
          <b>{{ player.jersey }}</b>
          <div>
            <small>{{ teams[side].name }}</small>
            <StageFit
              :text="shortName(player.name, 18)"
              :size="56"
              :width="270"
              :weight="780"
              :widest="106"
            />
          </div>
          <strong><StageCount :to="player.points" :still="still" /><em>分</em></strong>
          <span class="best__units"><StageUnits :units="unitsOf(player)" /></span>
        </div>
        <div v-else class="line" :style="{ '--i': index }">
          <b>{{ player.jersey }}</b>
          <StageFit
            :text="shortName(player.name, 18)"
            :size="38"
            :width="250"
            :weight="640"
            :widest="104"
          />
          <span><StageUnits :units="unitsOf(player)" :at="index" /></span>
          <strong><StageCount :to="player.points" :at="index * 3" :still="still" /></strong>
        </div>
      </template>
      <p v-if="!leaders?.[side].length">{{ teams[side].name }}　還沒認出是誰得分</p>
      <p v-if="left[side]" class="left">另有 {{ left[side] }} 分看不清楚是誰打的</p>
    </section>
    <footer>
      <span v-for="kind in KINDS" :key="kind.key"
        ><i :style="{ background: kind.color }" />{{ kind.label }}</span
      >
    </footer>
  </div>
</template>

<style scoped>
.leaders {
  position: absolute;
  inset: 0;
  color: var(--chalk);
}
.leaders > section {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  top: 0;
  left: 0;
  width: 950px;
}
.leaders > section.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
  right: 0;
  left: auto;
}
.best {
  position: relative;
  height: 400px;
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr) auto;
  align-items: center;
  gap: 24px;
  padding: 0 84px 86px 70px;
  box-sizing: border-box;
  isolation: isolate;
  color: var(--kit-ink);
  animation: open-left var(--plate) both;
}
.away .best {
  padding: 0 84px 86px 54px;
  animation-name: open-right;
}
.best > b {
  font-size: 290px;
  font-stretch: 76%;
  font-weight: 860;
  line-height: 0.8;
  letter-spacing: -0.03em;
  text-align: center;
  animation: rise 0.5s 0.16s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.best > div {
  min-width: 0;
  display: grid;
  gap: 18px;
}
small {
  font-size: 34px;
  font-weight: 600;
  opacity: 0.85;
}
.best strong {
  display: flex;
  align-items: baseline;
  font-size: 160px;
  font-stretch: 82%;
  font-weight: 860;
  line-height: 0.8;
}
.best em {
  margin-left: 8px;
  font-size: 40px;
  font-style: normal;
  font-weight: 640;
}
.best__units {
  position: absolute;
  right: 84px;
  bottom: 34px;
  left: 84px;
  height: 58px;
}
/* On the colour of a team the pieces need an edge of their own. */
.best__units :deep(i) {
  max-width: 40px;
  outline: 3px solid #0b0d10;
}
.line {
  height: 116px;
  display: grid;
  grid-template-columns: 110px 260px minmax(0, 1fr) 96px;
  align-items: center;
  gap: 18px;
  margin: 0 84px 0 70px;
  border-bottom: 2px solid #ffffff26;
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * 0.07s) both;
}
.away .line {
  margin-left: 54px;
}
.line b {
  font-size: 68px;
  font-stretch: 84%;
  font-weight: 760;
  text-align: center;
}
.line > span:not(.fit) {
  height: 40px;
}
.line strong {
  font-size: 76px;
  font-stretch: 86%;
  font-weight: 800;
  text-align: right;
}
p {
  margin: 0;
  padding: 150px 84px;
  color: #c3cad3;
  font-size: 40px;
}
.left {
  padding: 24px 84px 0 88px;
  font-size: 28px;
  animation: rise var(--board-in) 0.6s both;
}
footer {
  position: absolute;
  right: 0;
  bottom: 44px;
  left: 0;
  display: flex;
  justify-content: center;
  gap: 56px;
  font-size: 30px;
  font-weight: 600;
}
footer span {
  display: flex;
  align-items: center;
  gap: 16px;
}
footer i {
  width: 20px;
  height: 34px;
  transform: skewX(-8.4deg);
}
.still *,
.still :deep(*) {
  animation: none !important;
}
@keyframes open-left {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
@keyframes open-right {
  from {
    clip-path: inset(0 0 0 100%);
  }
  to {
    clip-path: inset(0);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(40px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .leaders *,
  .leaders :deep(*) {
    animation: none !important;
  }
}
</style>
