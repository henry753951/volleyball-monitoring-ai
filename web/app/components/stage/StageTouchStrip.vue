<script setup lang="ts">
import { computed, useTemplateRef, watchEffect } from 'vue'
import { useStageLayout } from '~/composables/stage/useStageLayout'
import { STAGE_WIDTH } from '~/lib/stage/stageMotion'
import { hitVar, type HitGroup } from '~/utils/replay/hitColors'
import type { ReplayTouch } from '~/utils/replay/replayTouches'

const props = defineProps<{
  hits: readonly Pick<ReplayTouch, 'id' | 'group' | 'seconds' | 'landing'>[]
  clock: { at: number; duration: number }
}>()

const { layout } = useStageLayout()
const width = computed(() => {
  const plate = (side: string) => layout?.blocks.get('name-' + side)?.rect.width ?? 0
  return Math.min(850, STAGE_WIDTH - 2 * (Math.max(plate('left'), plate('right')) + 24))
})
const shapes: Record<HitGroup, string> = {
  serve: 'M-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0',
  receive: 'M-9-6H9L0 8Z',
  set: 'M-9 6H9L0-8Z',
  attack: 'M0-10L9 0 0 10-9 0Z',
  block: 'M-7-8H7V8H-7Z',
  other: 'M-4-7H4V7H-4Z',
}

const length = computed(() => width.value - 32)
const marks = computed(() => {
  const { duration } = props.clock
  if (!Number.isFinite(duration) || duration <= 0 || length.value <= 0) return []
  const touches = props.hits.filter(h => !h.landing && h.seconds >= 0 && h.seconds <= duration)
  const gap = Math.min(24, length.value / Math.max(1, touches.length - 1))
  // Spread adjacent contacts (often a spike and a block) around their actual time.
  // Both passes leave room for every other mark, even at either end of the clip.
  const marks = touches.map(({ seconds, group, id }, i) => ({
    id,
    group,
    seconds,
    x: Math.max(
      i * gap,
      Math.min(length.value - (touches.length - 1 - i) * gap, (seconds / duration) * length.value),
    ),
    scale: gap / 24,
  }))
  let right = length.value + gap
  const backwards = marks
    .toReversed()
    .map(mark => (right = Math.min(mark.x, right - gap)))
    .reverse()
  let left = -gap
  for (const [i, mark] of marks.entries()) {
    left = Math.max(mark.x, left + gap)
    mark.x = (left + backwards[i]!) / 2
  }
  return marks
})
const current = computed(() => marks.value.findLastIndex(mark => mark.seconds <= props.clock.at))
const progress = useTemplateRef<SVGLineElement>('progress')
watchEffect(() => {
  if (!progress.value) return
  // Keep the line in step with the spread-out marks on seeks and slow playback.
  const before = marks.value[current.value]
  const after = marks.value[current.value + 1]
  const start = before?.seconds ?? 0
  const end = after?.seconds ?? props.clock.duration
  const from = before?.x ?? 0
  const to = after?.x ?? length.value
  const share = end > start ? Math.min(1, Math.max(0, (props.clock.at - start) / (end - start))) : 1
  progress.value.style.transform = `scaleX(${(from + (to - from) * share) / length.value})`
})
</script>

<template>
  <svg
    v-if="marks.length"
    class="touch-strip"
    :width="width"
    height="32"
    role="img"
    :aria-label="`已觸球 ${current + 1} 次，共 ${marks.length} 次`"
  >
    <g transform="translate(16 16)">
      <line :x2="length" stroke="#0a0d17" stroke-width="8" opacity=".65" />
      <line :x2="length" stroke="white" stroke-width="4" opacity=".3" />
      <line ref="progress" :x2="length" stroke="white" stroke-width="4" />
      <g
        v-for="(mark, index) in marks"
        :key="mark.id"
        :transform="`translate(${mark.x} 0) scale(${mark.scale})`"
        :class="{ ahead: index > current, now: index === current }"
      >
        <path :d="shapes[mark.group]" :fill="hitVar(mark.group)" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.touch-strip {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  pointer-events: none;
  stroke-linecap: round;
  stroke-linejoin: round;
  filter: drop-shadow(0 1px 2px #0009);
}
path {
  stroke: #10141f;
  stroke-width: 3px;
  paint-order: stroke fill;
  transition:
    opacity var(--layer),
    transform var(--board-in),
    stroke var(--layer);
}
.ahead path {
  opacity: 0.65;
}
.now path {
  stroke: white;
  stroke-width: 4px;
  transform: scale(1.25);
}
</style>
