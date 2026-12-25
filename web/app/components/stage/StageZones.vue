<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { courtSpot } from '~/lib/courtCamera'
import type { TeamColors } from '~/lib/stageLink'
import { BOARD } from '~/lib/stageMotion'
import {
  busiestZone,
  isIn,
  sceneSpots,
  ZONE_TITLES,
  zoneName,
  type ZonesScene,
} from '~/utils/courtZones'
import { stageTeams } from '~/utils/stagePresentation'

/** Where a team or a player puts the ball, or where a team loses its points. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: ZonesScene
  colors: TeamColors
  still?: boolean
}>()
/** The figure comes when all balls are down. */
const settled = ref(false)
const teams = computed(() => stageTeams(props.match))
const spots = computed(() =>
  teams.value && props.analytics ? sceneSpots(props.analytics, teams.value, props.scene) : [],
)
const balls = computed(() => {
  const hits = new Map((props.analytics?.action_events ?? []).map(hit => [hit.id, hit]))
  return spots.value.flatMap(spot => {
    const hit = hits.get(spot.id)
    if (!hit?.route_start) return []
    const from = courtSpot(hit.route_start)
    // As if every team played from the left.
    const turned = hit.court_side === 'right' ? { x: -from.x, y: -from.y } : from
    return [{ ...spot, from: turned, serve: hit.action_key === 'serve' }]
  })
})
const inside = computed(() => spots.value.filter(isIn).length)
const top = computed(() => busiestZone(spots.value))
const player = computed(() =>
  props.analytics?.players.find(item => item.roster_entry_id === props.scene.rosterEntryId),
)
const weak = computed(() => props.scene.show === 'weak')
/** The colour of whoever hit the balls. */
const hitter = computed(() =>
  weak.value ? (props.scene.side === 'home' ? 'away' : 'home') : props.scene.side,
)
</script>

<template>
  <div v-if="teams" class="where" :class="{ settled }">
    <StageZoneCourt
      :balls="balls"
      :hitter="hitter"
      :about="scene.side"
      :colors="colors"
      :names="{ left: teams.home.name, right: teams.away.name }"
      :marked="scene.fine ? null : top"
      :cut="scene.fine ? 6 : 3"
      :still="still"
      @settled="settled = true"
    />
    <div
      class="where__who"
      :style="{
        '--kit': `var(--${scene.side})`,
        '--kit-ink': `var(--${scene.side}-ink, #fff)`,
      }"
    >
      <b v-if="player">{{ player.jersey_number }}</b>
      <StageFit
        :text="player?.name ?? teams[scene.side].name"
        :size="58"
        :width="player ? 480 : 600"
        :weight="720"
        :widest="104"
      />
    </div>
    <h1>
      {{ ZONE_TITLES[scene.show]
      }}<small v-if="weak">{{ teams[hitter].name }} 打進來的得分球</small>
    </h1>
    <div v-if="settled" class="where__say">
      <template v-if="top">
        <strong
          ><BitsCountUp
            :to="Math.round(top.share * 100)"
            :delay="BOARD.inDelay"
            :duration="BOARD.count"
          /><small>%</small></strong
        >
        <p>{{ weak ? '丟在' : '打到' }}{{ zoneName(top) }}</p>
        <p class="quiet">{{ inside }} 球裡有 {{ top.count }} 球</p>
      </template>
      <template v-else>
        <strong>{{ inside }}<small>球</small></strong>
        <p>{{ weak ? '丟分的位置很平均' : '落點很平均' }}</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.where {
  position: absolute;
  inset: 0;
}
.where__who {
  position: absolute;
  top: 84px;
  left: 110px;
  height: 104px;
  display: flex;
  align-items: center;
  gap: 26px;
  padding: 0 40px 0 34px;
  background: var(--kit);
  color: var(--kit-ink);
  animation: open var(--plate) both;
}
.where__who b {
  font-size: 72px;
  font-stretch: 92%;
  font-weight: 780;
}
.where h1 {
  position: absolute;
  top: 224px;
  left: 110px;
  margin: 0;
  font-size: 84px;
  font-weight: 740;
  line-height: 1.1;
  animation: rise var(--board-in) var(--board-delay) both;
}
.where h1 small {
  display: block;
  margin-top: 12px;
  color: #c3cad3;
  font-size: 34px;
  font-weight: 560;
}
.where__say {
  position: absolute;
  bottom: 96px;
  left: 110px;
  animation: rise var(--board-in) 0.18s both;
}
.where__say strong {
  display: block;
  font-size: 300px;
  font-stretch: 88%;
  font-weight: 780;
  letter-spacing: -0.02em;
  line-height: 0.95;
}
.where__say strong small {
  margin-left: 10px;
  font-size: 110px;
}
.where__say p {
  margin: 26px 0 0;
  font-size: 50px;
  font-weight: 680;
  line-height: 1.1;
}
.where__say .quiet {
  margin-top: 16px;
  color: #c3cad3;
  font-size: 32px;
  font-weight: 500;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(28px);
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
