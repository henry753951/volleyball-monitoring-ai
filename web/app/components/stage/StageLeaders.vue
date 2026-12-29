<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  stageLeaders,
  stageMoments,
  unnamedPoints,
  type StageLeader,
} from '~/utils/stage/stageHighlights'
import { stageTeams } from '~/utils/stage/stagePresentation'
import { shortName } from '~/utils/stage/stageText'

/** Who made the points: every point is a piece, and what it was stands under its group. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  /** One set only. */
  setNumber?: number | null
  still?: boolean
}>()
const SIDES = ['home', 'away'] as const
const SHOWN = 5
const KINDS = [
  { key: 'spikes', label: '殺球' },
  { key: 'blocks', label: '攔網' },
  { key: 'aces', label: '發球' },
] as const
const teams = computed(() => stageTeams(props.match))
const moments = computed(() => {
  const all = props.analytics ? stageMoments(props.match, props.analytics) : []
  return props.setNumber ? all.filter(item => item.setNumber === props.setNumber) : all
})
const leaders = computed(() =>
  props.analytics ? stageLeaders(props.match, props.analytics, moments.value) : null,
)
const left = computed(() => unnamedPoints(moments.value))
const reelOf = (player: StageLeader) =>
  ({
    kind: 'reel',
    reel: 'best',
    setNumber: props.setNumber ?? null,
    rosterEntryId: player.id,
  }) as const
/** Shades of one colour: a second set of colours looked like stickers on the kits. */
const groupsOf = (player: StageLeader) =>
  KINDS.filter(({ key }) => player[key]).map(({ key, label }) => ({
    key,
    label: `${label} ${player[key]}`,
    count: player[key],
    units: Array.from({ length: player[key] }, () => ({ color: `var(--${key})` })),
  }))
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
            <StageJump :to="reelOf(player)" what="播這位球員的得分">
              <StageFit
                :text="shortName(player.name, 18)"
                :size="56"
                :width="232"
                :weight="780"
                :widest="106"
              />
            </StageJump>
          </div>
          <strong><StageCount :to="player.points" :still="still" /><em>分</em></strong>
          <span class="groups">
            <span
              v-for="group in groupsOf(player)"
              :key="group.key"
              :style="{ '--count': group.count }"
              ><StageUnits :units="group.units" /><i>{{ group.label }}</i></span
            >
          </span>
        </div>
        <div v-else class="line" :style="{ '--i': index }">
          <b>{{ player.jersey }}</b>
          <StageJump :to="reelOf(player)" what="播這位球員的得分">
            <StageFit
              :text="shortName(player.name, 18)"
              :size="38"
              :width="230"
              :weight="640"
              :widest="104"
            />
          </StageJump>
          <span class="groups">
            <span
              v-for="group in groupsOf(player)"
              :key="group.key"
              :style="{ '--count': group.count }"
              ><StageUnits :units="group.units" :at="index" /><i>{{ group.label }}</i></span
            >
          </span>
          <strong><StageCount :to="player.points" :at="index * 3" :still="still" /></strong>
        </div>
      </template>
      <p v-if="!leaders?.[side].length">{{ teams[side].name }}　尚無得分紀錄</p>
      <p v-if="left[side]" class="left">未辨識 {{ left[side] }} 分</p>
    </section>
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
  grid-template-columns: 280px minmax(0, 1fr) auto;
  align-items: center;
  gap: 30px;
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
/* One group for each way to win a point, as wide as its pieces but never narrower than its name. */
.groups {
  --spikes: var(--kit);
  --blocks: color-mix(in srgb, var(--kit) 48%, #fff);
  --aces: #fff;
  display: flex;
  gap: 20px;
}
.groups > span {
  min-width: 74px;
  max-width: calc(var(--count) * 34px);
  display: grid;
  flex: var(--count) 1 0;
  grid-template-rows: 30px auto;
  gap: 9px;
}
.groups > span > i {
  color: #c3cad3;
  font-size: 23px;
  font-style: normal;
  font-weight: 600;
  white-space: nowrap;
}
.best .groups {
  --spikes: var(--kit-ink);
  --blocks: color-mix(in srgb, var(--kit-ink) 62%, var(--kit));
  --aces: #0b0d10;
  position: absolute;
  right: 84px;
  bottom: 26px;
  left: 84px;
}
.best .groups > span {
  min-width: 96px;
  max-width: calc(var(--count) * 46px);
  grid-template-rows: 40px auto;
}
.best .groups > span > i {
  color: inherit;
  font-size: 27px;
}
.line {
  height: 116px;
  display: grid;
  grid-template-columns: 104px 236px minmax(0, 1fr) 90px;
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
