<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageScene, TeamColors } from '~/lib/stage/stageLink'
import type { Flight } from '~/utils/court/flights'

/** Which board belongs to a scene. Each one is a picture of its own, with one lean and one timing. */
defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: StageScene
  colors: TeamColors
  flights: readonly Flight[]
  still?: boolean
}>()
</script>

<template>
  <div class="boards">
    <StageScoutStories
      v-if="
        scene.kind === 'distribution' || scene.kind === 'connections' || scene.kind === 'attackers'
      "
      :still="still"
      :match="match"
      :analytics="analytics"
      :scene="scene"
    />
    <StageSets
      v-else-if="scene.kind === 'sets'"
      :match="match"
      :analytics="analytics"
      :still="still"
    />
    <StageVersus
      v-else-if="scene.kind === 'teams'"
      :match="match"
      :analytics="analytics"
      :still="still"
    />
    <StageLeaders
      v-else-if="scene.kind === 'leaders'"
      :set-number="scene.setNumber"
      :match="match"
      :analytics="analytics"
      :still="still"
    />
    <StageFlow
      v-else-if="scene.kind === 'flow'"
      :match="match"
      :analytics="analytics"
      :set-number="scene.setNumber"
      :still="still"
    />
    <StageZones
      v-else-if="scene.kind === 'zones'"
      :match="match"
      :analytics="analytics"
      :scene="scene"
      :colors="colors"
      :still="still"
    />
    <StageRoutes
      v-else-if="scene.kind === 'routes'"
      :match="match"
      :analytics="analytics"
      :scene="scene"
      :colors="colors"
      :flights="flights"
      :still="still"
    />
    <StageSpeeds
      v-else-if="scene.kind === 'speeds'"
      :match="match"
      :analytics="analytics"
      :show="scene.show"
      :set-number="scene.setNumber"
      :flights="flights"
      :still="still"
    />
  </div>
</template>

<style scoped>
.boards {
  position: absolute;
  inset: 0;
  color: var(--chalk);
}
</style>
