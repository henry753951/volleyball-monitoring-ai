<script setup lang="ts">
import type { Anchor } from '~/utils/stage/stageLayout'
import type { MotionPanel } from '~/utils/replay/motionLayers'
import { provideStageLayout } from '~/composables/stage/useStageLayout'
const props = defineProps<{
  panels: MotionPanel[]
  stage: boolean
  width: number
  playerSide?: 'left' | 'right' | null
  scoreCorner?: 'left' | 'right'
  map?: boolean
  inset?: { w: number; h: number; top: number; left: number } | null
}>()
// The switcher already owns a layout including the score, court, team names and callouts.
// A regular video has its own smaller set of obstructions in the same 1920×1080 space.
const layout = props.stage ? null : provideStageLayout()
const scale = computed(() => (props.stage ? 1 : props.width / 1920))
watchEffect(() => {
  if (!layout || !scale.value) return
  const { inset, width } = props
  const k = 1 / scale.value
  const mapWidth = Math.min(220, Math.max(130, width * 0.2))
  const block = inset
    ? { x: inset.left * k, y: inset.top * k, width: inset.w * k, height: inset.h * k }
    : props.map
      ? {
          x: 1920 - (mapWidth * 1.22 + 14) * k,
          y: 0,
          width: (mapWidth * 1.22 + 14) * k,
          height: (mapWidth * 0.72 + 14) * k,
        }
      : null
  layout.block('inset', block)
  const margin = Math.min(210, Math.max(105, 34 * k))
  layout.block('names', { x: 0, y: 1080 - margin, width: 1920, height: margin })
})
usePictureZone('data', () =>
  [...(layout?.placed.value.values() ?? [])].map(p => {
    const k = scale.value
    return { x: p.x * k, y: p.y * k, width: p.width * k, height: p.height * k }
  }),
)
const preferences = computed<Record<MotionPanel['kind'], Anchor[]>>(() => {
  const edge = props.scoreCorner === 'right' ? 'right' : 'left'
  const other = edge === 'left' ? 'right' : 'left'
  return {
    group: [`top-${edge}`, `bottom-${edge}`],
    ball: [`top-${other}`, `bottom-${other}`],
    player: props.playerSide ? [`bottom-${props.playerSide}`, 'bottom'] : ['bottom'],
  }
})
</script>
<template>
  <div
    class="hud"
    :class="{ compact: !stage && width < 830 }"
    :style="{ transform: 'scale(' + scale + ')' }"
  >
    <StagePlace
      v-for="panel in panels"
      :key="panel.kind"
      :places="preferences[panel.kind]"
      :order="5"
      :smallest="0.76"
    >
      <div :data-hud="panel.kind" data-copy="text">
        <div v-for="([label, value], i) in panel.rows" :key="i" class="pair">
          <span v-if="label">{{ label }}</span
          ><b>{{ value }}</b>
        </div>
      </div>
    </StagePlace>
  </div>
</template>
<style scoped>
.hud {
  position: absolute;
  inset: 0 auto auto 0;
  width: 1920px;
  height: 1080px;
  transform-origin: top left;
  pointer-events: none;
  font-size: 22px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  color: white;
}
.hud.compact {
  font-size: 29px;
}
[data-hud] {
  padding: 0.29em 0.58em;
  background: rgb(10 15 21 / 84%);
  border-radius: 0.23em;
  display: grid;
  gap: 0.1em;
}
.pair {
  display: flex;
  align-items: baseline;
  gap: 0.5em;
  justify-content: space-between;
  white-space: nowrap;
}
.pair span {
  color: #dee4eb;
  font-weight: 500;
  font-size: 0.93em;
}
.pair b {
  font-weight: 650;
}
.hud :deep(.place.stands) {
  transition: none;
}
</style>
