<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type {
  StageLayers,
  StagePane,
  StagePictureMessage,
  StagePlayback,
  StageScene,
  TeamColors,
} from '~/lib/stageLink'

/** Two pictures side by side, each a whole big screen of its own, under the names of the teams. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: Extract<StageScene, { kind: 'split' }>
  layers: StageLayers
  colors: TeamColors
  level: number
  playback: StagePlayback
  still?: boolean
  /** The director's copy: moving pictures come from the big screen. */
  mirror?: boolean
  picture?: StagePictureMessage | null
}>()
const root = useTemplateRef<HTMLElement>('root')
const panes = computed(() => [props.scene.left, props.scene.right])
const moves = (pane: StagePane) => pane.kind === 'live' || pane.kind === 'rally'
/** A replayed rally starts over as long as the screen is split. */
const rounds = reactive([0, 0])
const TITLES = { live: '比賽', sets: '局數', teams: '兩隊比較', leaders: '得分' } as const
function title(pane: StagePane) {
  if (pane.kind !== 'rally') return TITLES[pane.kind]
  const rally = props.match.rallies.find(item => item.id === pane.rallyId)
  return rally ? `回放 第 ${rally.display_set_number} 局 第 ${rally.display_ordinal} 球` : '回放'
}
defineExpose({ root })
</script>

<template>
  <div ref="root" class="split">
    <StagePicture v-if="mirror && picture" class="split__copy" :picture="picture" />
    <section v-for="(pane, index) in panes" :key="`${index}${JSON.stringify(pane)}`">
      <div class="split__box" :class="{ open: mirror && moves(pane) }">
        <div v-if="!(mirror && moves(pane))" class="split__stage">
          <template v-if="pane.kind === 'live'">
            <p v-if="still">比賽畫面</p>
            <StageLive
              v-else
              :match="match"
              on-air
              :stops="playback.matchEnd === 'stop'"
              :rate="playback.rate"
              :overlay="{ match, analytics, layers, colors, level }"
            />
          </template>
          <StageRally
            v-else-if="pane.kind === 'rally'"
            :key="rounds[index]"
            :match="match"
            :analytics="analytics"
            :rally-id="pane.rallyId"
            :playing="!still"
            :layers="layers"
            :colors="colors"
            :level="level"
            :still="still"
            :rate="playback.rate"
            @ended="rounds[index]! += 1"
          />
          <StageBoards v-else :match="match" :analytics="analytics" :scene="pane" />
        </div>
      </div>
      <h2>{{ title(pane) }}</h2>
    </section>
  </div>
</template>

<style scoped>
.split,
.split__copy {
  position: absolute;
  inset: 0;
}
.split__copy {
  clip-path: inset(290px 40px 280px);
}
.split section {
  position: absolute;
  top: 290px;
  left: 40px;
  width: 906px;
}
.split section + section {
  right: 40px;
  left: auto;
}
.split__box {
  position: relative;
  height: 510px;
  overflow: hidden;
  border: 1px solid #ffffff2e;
  background: #0f1217;
}
.split__box.open {
  background: transparent;
}
.split__stage {
  position: absolute;
  width: 1920px;
  height: 1080px;
  transform: scale(0.472);
  transform-origin: 0 0;
}
.split__stage p {
  height: 100%;
  display: grid;
  place-items: center;
  margin: 0;
  color: #98a2ae;
  font-size: 90px;
}
.split h2 {
  margin: 18px 0 0;
  font-size: 34px;
  font-weight: 650;
}
</style>
