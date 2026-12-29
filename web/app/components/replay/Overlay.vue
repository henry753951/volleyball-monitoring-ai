<script setup lang="ts">
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import type { ReplayLayers } from '~/composables/replay/useReplayLayers'
import type { ReplayClock } from '~/utils/replay/replayClock'
import { createReplayOverlay } from '~/utils/replay/replayOverlay'
import type { CourtSide, ReplayPerson, ReplayTouch } from '~/utils/replay/replayTouches'

/** Lies exactly over the picture of the video; the page gives it that place. */
const props = defineProps<{
  clock: ReplayClock
  chunk: AnalysisFrameChunk | null
  layers: ReplayLayers
  touches: ReplayTouch[]
  sides: ReadonlyMap<number, CourtSide>
  named: ReadonlyMap<number, ReplayPerson>
  colors: Record<CourtSide, string>
  fps: number
}>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const paint = createReplayOverlay()
const zones = usePictureZones()
/** The block before stays, so the trail does not break where a new one begins. */
let chunks: AnalysisFrameChunk[] = []
let width = 0
let height = 0
let observer: ResizeObserver | null = null

function draw() {
  const context = width ? canvas.value?.getContext('2d') : null
  if (!context) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  paint(context, {
    avoid: zones(),
    chunks,
    frame: props.clock.frame.value,
    fps: props.fps,
    layers: props.layers,
    touches: props.touches,
    sides: props.sides,
    named: props.named,
    colors: props.colors,
    width,
    height,
  })
}
function measure(box: { width: number; height: number }) {
  const element = canvas.value
  if (!element) return
  ;({ width, height } = box)
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  element.width = Math.max(1, Math.round(width * ratio))
  element.height = Math.max(1, Math.round(height * ratio))
  draw()
}

watch(
  () => props.chunk,
  chunk => {
    if (chunk && !chunks.includes(chunk))
      chunks = [...chunks.filter(item => item.analysisId === chunk.analysisId).slice(-1), chunk]
  },
  { immediate: true, flush: 'sync' },
)
// The frame callback of the video already runs in the drawing step: waiting for another one would
// make the overlay trail the picture.
watch(() => props.clock.frame.value, draw, { flush: 'sync' })
watch(
  () => [zones(), props.chunk, props.layers, props.touches, props.sides, props.named, props.colors],
  draw,
  { flush: 'post' },
)
onMounted(() => {
  if (!canvas.value) return
  measure(canvas.value.getBoundingClientRect())
  void document.fonts?.ready.then(draw)
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(([entry]) => entry && measure(entry.contentRect))
  observer.observe(canvas.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <canvas ref="canvas" class="replay-overlay" aria-hidden="true" />
</template>

<style scoped>
.replay-overlay {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
