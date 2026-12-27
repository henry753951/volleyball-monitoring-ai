<script setup lang="ts">
import type { Anchor } from '~/utils/stageLayout'
import type { MotionPanel } from '~/utils/motionLayers'
import { provideStageLayout } from '~/composables/useStageLayout'
const props = defineProps<{
  panels: MotionPanel[]
  stage: boolean
  width: number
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
const preferences = computed<Record<MotionPanel['kind'], Anchor[]>>(() => {
  const edge = props.scoreCorner === 'right' ? 'right' : 'left'
  const other = edge === 'left' ? 'right' : 'left'
  return {
    group: [`top-${edge}`, `bottom-${edge}`],
    ball: [`top-${other}`, `bottom-${other}`],
    player: [`bottom-${edge}`, 'bottom'],
    pose: [`bottom-${other}`, 'bottom'],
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
          <span>{{ label }}</span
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
  font-size: 24px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  color: white;
}
.hud.compact {
  font-size: 31px;
}
[data-hud] {
  --tone: #83f1cd;
  padding: 10px 18px;
  background: linear-gradient(110deg, #0a1728f5, #0b1423de);
  border-left: 5px solid var(--tone);
  border-radius: 5px;
  display: grid;
  gap: 6px;
  box-shadow: 0 3px 10px #0002;
}
[data-hud='ball'] {
  --tone: #ffd672;
  border-left: none;
  border-right: 5px solid var(--tone);
}
[data-hud='pose'] {
  --tone: #b5ceff;
  border-left: none;
  border-right: 5px solid var(--tone);
}
[data-hud='player'] {
  --tone: #a9d8ff;
}
.pair {
  display: flex;
  align-items: baseline;
  gap: 0.7em;
  justify-content: space-between;
  white-space: nowrap;
}
.pair span {
  font-size: 0.86em;
  color: var(--tone);
  font-weight: 600;
}
.pair b {
  font-weight: 650;
  letter-spacing: 0.015em;
}
.pair + .pair {
  font-size: 0.88em;
  color: #f2f6fa;
}
.hud:not(.compact) [data-hud='pose'] {
  font-size: 21px;
}
</style>
