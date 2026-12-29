<script setup lang="ts">
import { flightColorAt, hitGroup } from '~/utils/replay/hitColors'
import { useElementSize } from '@vueuse/core'
import { computed, ref, useTemplateRef, watch } from 'vue'
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { STAGE_WIDTH } from '~/lib/stage/stageMotion'
import type { SeenPerson } from '~/utils/annotate/markedHits'
import type { OverlayLayers } from '~/utils/annotate/overlayPreferences'
import {
  boxesAt,
  drawBox,
  drawFoundCourt,
  drawTag,
  drawTrail,
  trailAt,
  type StageBox,
} from '~/utils/stage/stageOverlay'
import { resolveVideoContentRect } from '~/utils/media/videoContentRect'

/** Drawn like the big screen: the way of the ball, and only the one who plays it. */
export interface OverlayHit {
  frame: number
  trackId: number | null
  label: string
  kind: string | null
}
const props = defineProps<{
  frame: number
  fps: number
  videoWidth: number
  videoHeight: number
  chunk: AnalysisFrameChunk | null
  layers: OverlayLayers
  hits: readonly OverlayHit[]
  people: readonly SeenPerson[]
  colors: { left: string; right: string }
  /** The hitter of the hit that is being changed; everybody else can be clicked then. */
  chosen: number | null
  picking: boolean
}>()
const emit = defineEmits<{
  person: [value: { trackId: number; x: number; y: number }]
  empty: []
}>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = useElementSize(canvas)
const hovered = ref<number | null>(null)
/** The block before stays, so the trail does not break where a new one begins. */
let chunks: AnalysisFrameChunk[] = []
const rect = computed(() => ({
  x: 0,
  y: 0,
  width: STAGE_WIDTH,
  height: (STAGE_WIDTH * props.videoHeight) / Math.max(1, props.videoWidth),
}))
const byTrack = computed(() => new Map(props.people.map(person => [person.trackId, person])))
const colorOf = (trackId: number) => {
  const side = byTrack.value.get(trackId)?.side
  return side ? props.colors[side] : '#e9edf2'
}
const BEFORE_S = 0.4
const AFTER_S = 0.75

function content() {
  return resolveVideoContentRect(
    { x: 0, y: 0, width: size.width.value, height: size.height.value },
    props.videoWidth,
    props.videoHeight,
  )
}
function boxes(): StageBox[] {
  const chunk = chunks.find(
    item =>
      props.frame >= Number(item.startFrameIndex) &&
      props.frame < Number(item.startFrameIndex) + item.frameCount,
  )
  return chunk ? boxesAt(chunk, props.frame, rect.value) : []
}

function draw() {
  const element = canvas.value
  const context = element?.getContext('2d')
  if (!element || !context || !size.width.value) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const width = Math.round(size.width.value * ratio)
  const height = Math.round(size.height.value * ratio)
  if (element.width !== width) element.width = width
  if (element.height !== height) element.height = height
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, width, height)
  const area = content()
  const scale = (area.width / STAGE_WIDTH) * ratio
  context.setTransform(scale, 0, 0, scale, area.x * ratio, area.y * ratio)
  const { layers, frame } = props
  if (layers.lines) drawFoundCourt(context, chunks, frame, rect.value, props.colors)
  const now = boxes()
  const near = props.hits.find(
    hit => frame >= hit.frame - BEFORE_S * props.fps && frame <= hit.frame + AFTER_S * props.fps,
  )
  const marked = props.chosen ?? near?.trackId ?? null
  const taken: Parameters<typeof drawTag>[4] = []
  for (const box of now) {
    const person = byTrack.value.get(box.trackId)
    const main = box.trackId === marked && (layers.hitter || props.picking)
    const hover = box.trackId === hovered.value
    if (!main && !hover && !(layers.everyone && person?.side)) continue
    context.globalAlpha = main || hover ? 1 : 0.55
    drawBox(context, box, main || hover ? colorOf(box.trackId) : '#e9edf2')
    if (!main && !hover) continue
    const player = person?.player
    drawTag(
      context,
      box,
      { side: 'home', id: null, jersey: player?.jersey ?? null, name: player?.name ?? null },
      colorOf(box.trackId),
      taken,
      main ? near?.label : player ? undefined : '不知道是誰',
    )
  }
  context.globalAlpha = 1
  if (layers.ball) {
    const flown = props.hits.map(hit => ({ at: hit.frame, hit: hitGroup(hit.kind) }))
    drawTrail(context, trailAt(chunks, frame, rect.value), frame, at => flightColorAt(flown, at))
  }
}

/** The smallest box under the pointer: whoever stands in front of the others. */
function personAt(event: MouseEvent) {
  const element = canvas.value
  if (!element) return null
  const bounds = element.getBoundingClientRect()
  const area = content()
  const x = ((event.clientX - bounds.left - area.x) / area.width) * STAGE_WIDTH
  const y = ((event.clientY - bounds.top - area.y) / area.width) * STAGE_WIDTH
  const SLACK = 8
  return (
    boxes()
      .filter(
        box =>
          x >= box.x - SLACK &&
          x <= box.x + box.width + SLACK &&
          y >= box.y - SLACK &&
          y <= box.y + box.height + SLACK,
      )
      .toSorted((left, right) => left.width * left.height - right.width * right.height)[0]
      ?.trackId ?? null
  )
}
function click(event: MouseEvent) {
  const trackId = personAt(event)
  if (trackId === null) emit('empty')
  else emit('person', { trackId, x: event.clientX, y: event.clientY })
}
function move(event: PointerEvent) {
  const next = event.pointerType === 'touch' ? null : personAt(event)
  if (next === hovered.value) return
  hovered.value = next
  draw()
}
function leave() {
  hovered.value = null
  draw()
}

watch(
  () => props.chunk,
  chunk => {
    if (chunk && !chunks.includes(chunk)) chunks = [...chunks.slice(-1), chunk]
    draw()
  },
  { immediate: true, flush: 'post' },
)
// Together with the frame of the video, or the ball would trail behind it.
watch(() => props.frame, draw, { flush: 'sync' })
watch(
  [
    () => ({ ...props.layers }),
    () => props.hits,
    () => props.people,
    () => props.colors,
    () => props.chosen,
    () => props.picking,
    size.width,
    size.height,
  ],
  draw,
  { flush: 'post' },
)

/** Who is nearest to the ball in this frame; that is most often the one who hits it. */
function nearestToBall(frame: number): number | null {
  const ball = trailAt(chunks, frame, rect.value).at(-1)?.at(-1)
  const chunk = chunks.find(
    item =>
      frame >= Number(item.startFrameIndex) &&
      frame < Number(item.startFrameIndex) + item.frameCount,
  )
  if (!ball || frame - ball.frame > 4 || !chunk) return null
  const near = boxesAt(chunk, frame, rect.value)
    .filter(box => byTrack.value.get(box.trackId)?.side)
    .map(box => {
      const x = Math.max(box.x - ball.x, 0, ball.x - box.x - box.width)
      const y = Math.max(box.y - ball.y, 0, ball.y - box.y - box.height)
      return { trackId: box.trackId, away: Math.hypot(x, y) / box.height }
    })
    .toSorted((left, right) => left.away - right.away)[0]
  return near && near.away < 0.6 ? near.trackId : null
}
defineExpose({ nearestToBall })
</script>

<template>
  <canvas
    ref="canvas"
    class="overlay"
    :class="{ over: hovered !== null }"
    aria-label="影片上的球路和球員，點球員可以指定他是誰"
    @click="click"
    @pointermove="move"
    @pointerleave="leave"
  />
</template>

<style scoped>
.overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  width: 100%;
  height: 100%;
}
.over {
  cursor: pointer;
}
</style>
