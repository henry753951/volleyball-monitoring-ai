<script setup lang="ts">
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageLayers, TeamColors } from '~/lib/stageLink'
import { prefersStill, STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'
import { resolveFrameFromRate, resolveFrameFromTimeline } from '~/utils/overlayFrameTimeline'
import {
  boxesAt,
  coverRect,
  drawBox,
  drawTag,
  drawTrail,
  overlayPlayers,
  steadyBoxes,
  trailAt,
  type StageBox,
} from '~/utils/stageOverlay'
import { STAGE_LEVEL } from '~/utils/stageLevel'
import { rallyHits } from '~/utils/stageRally'
import { stageTeams } from '~/utils/stagePresentation'
import { STAGE_CORNER } from '~/lib/stageLink'

/** The way of the ball and the players, drawn on the frame of the video that is on screen. */
const props = defineProps<{
  rallyId: string
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  video: HTMLVideoElement | null
  layers: StageLayers
  colors: TeamColors
  level: number
  /** The clip itself has loaded: only then may this data use the line. */
  wanted: boolean
  /** Another title stands in the corner, or tells who played the ball. */
  titled?: boolean
  /** The point is over. */
  over?: boolean
}>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const saver = useDataSaver()
const showBoxes = computed(
  () => props.layers.on && props.layers.boxes && props.level < STAGE_LEVEL.noBoxes,
)
const showTrail = computed(
  () => props.layers.on && props.layers.ball && props.level < STAGE_LEVEL.noTrail,
)
/** On a line that has to be spared, the trail alone is not worth a megabyte. */
const needsData = computed(
  () => props.wanted && (showBoxes.value || (showTrail.value && !saver.active.value)),
)
const showCourt = computed(() => props.layers.on && props.layers.ball)
const replay = useStageReplay(() => (props.wanted && props.layers.on ? props.rallyId : null))
/** Only the start of a block, so nothing is worked out again on every frame. */
const block = ref(0)
const data = useAnalysisFrameChunks(() => replay.value?.analysis?.id ?? null, block, needsData)
/** The block before stays, so the trail does not break where a new one begins. */
let chunks: AnalysisFrameChunk[] = []
watch(data.currentChunk, chunk => {
  if (chunk && !chunks.includes(chunk)) chunks = [...chunks.slice(-1), chunk]
  draw()
})
const players = computed(() =>
  overlayPlayers(
    replay.value,
    props.match.teams[0]?.id ?? '',
    new Map((props.analytics?.players ?? []).map(item => [item.roster_entry_id, item.team_id])),
  ),
)
const corner = inject(STAGE_CORNER, ref('left'))
const teams = computed(() => stageTeams(props.match))
const leftIsAway = computed(
  () => replay.value !== null && replay.value.rally.left_team.id === teams.value?.away.id,
)
const courtNames = computed(() => ({
  left: replay.value?.rally.left_team.name ?? '',
  right: replay.value?.rally.right_team.name ?? '',
}))
const hits = computed(() =>
  rallyHits(
    replay.value,
    new Map((props.analytics?.players ?? []).map(item => [item.roster_entry_id, item.team_id])),
  ),
)
/** The number of touches so far. */
const count = ref(0)
const current = computed(() => hits.value[count.value - 1] ?? null)
const currentSide = computed(() =>
  current.value?.teamId ? (current.value.teamId === teams.value?.home.id ? 'home' : 'away') : null,
)
const pixels = computed(() =>
  props.level >= STAGE_LEVEL.smallCanvas
    ? { width: 1280, height: 720 }
    : { width: STAGE_WIDTH, height: STAGE_HEIGHT },
)

let boxes = new Map<number, StageBox>()
let lastFrame = -1
let skipped = false
let drawn = false
let mediaTime = 0

function frameAt(seconds: number) {
  const timing = data.manifest.value?.frame_timing
  const us = String(Math.round(seconds * 1_000_000))
  if (timing) return resolveFrameFromTimeline(us, timing.clip_time_us, timing.clip_end_time_us)
  const video = data.manifest.value?.video
  return video ? resolveFrameFromRate(us, video.fps, video.total_frames) : -1
}
function clear(context: CanvasRenderingContext2D) {
  if (!drawn) return
  drawn = false
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, context.canvas.width, context.canvas.height)
}
function draw() {
  const touches = hits.value.filter(hit => hit.at <= mediaTime + 0.04).length
  if (touches !== count.value) count.value = touches
  const context = canvas.value?.getContext('2d')
  const { video } = props
  if (!context) return
  const size = data.manifest.value?.chunk_frame_count
  const frame = size && video ? frameAt(mediaTime) : -1
  // Switched off, the last drawing fades out.
  if (!showBoxes.value && !showTrail.value) return
  if (frame < 0 || !size || !video) return clear(context)
  block.value = Math.floor(frame / size) * size
  clear(context)
  drawn = true
  const { width, height } = pixels.value
  context.setTransform(width / STAGE_WIDTH, 0, 0, height / STAGE_HEIGHT, 0, 0)
  const rect = coverRect(video.videoWidth, video.videoHeight)
  if (showBoxes.value) {
    const chunk = chunks.find(
      item =>
        frame >= Number(item.startFrameIndex) &&
        frame < Number(item.startFrameIndex) + item.frameCount,
    )
    const jumped = Math.abs(frame - lastFrame) > 6
    const measured = (chunk ? boxesAt(chunk, frame, rect) : []).filter(box =>
      players.value.has(box.trackId),
    )
    if (frame !== lastFrame) boxes = steadyBoxes(jumped ? new Map() : boxes, measured)
    // Farther players first, so nearer ones lie over them.
    const order = [...boxes.values()].toSorted((a, b) => a.y + a.height - b.y - b.height)
    for (const box of order)
      drawBox(context, box, props.colors[players.value.get(box.trackId)!.side])
    const tags: Parameters<typeof drawTag>[4] = []
    // The nearest first: their tags keep the best place.
    if (props.layers.names)
      for (const box of order.toReversed()) {
        const player = players.value.get(box.trackId)!
        drawTag(context, box, player, props.colors[player.side], tags)
      }
  }
  if (showTrail.value) drawTrail(context, trailAt(chunks, frame, rect), frame)
  lastFrame = frame
}

/* The time of the frame that is shown, not the clock of the player: a box must not trail behind. */
let stop: (() => void) | null = null
function follow(video: HTMLVideoElement | null) {
  stop?.()
  stop = null
  if (!video) return
  let id = 0
  const shown = (seconds: number) => {
    mediaTime = seconds
    if (props.level >= STAGE_LEVEL.halfRate) {
      skipped = !skipped
      if (skipped) return
    }
    draw()
  }
  if (typeof video.requestVideoFrameCallback === 'function') {
    const next = (_now: number, meta: VideoFrameCallbackMetadata) => {
      shown(meta.mediaTime)
      id = video.requestVideoFrameCallback(next)
    }
    id = video.requestVideoFrameCallback(next)
    stop = () => video.cancelVideoFrameCallback(id)
    return
  }
  const next = () => {
    if (video.currentTime !== mediaTime) shown(video.currentTime)
    id = requestAnimationFrame(next)
  }
  next()
  stop = () => cancelAnimationFrame(id)
}
watch(() => props.video, follow, { immediate: true, flush: 'post' })
// A switch has to work at once, also on a picture that stands still.
watch(
  [showBoxes, showTrail, () => props.layers.names, () => props.colors, players, pixels, hits],
  () => draw(),
  { flush: 'post' },
)
onBeforeUnmount(() => stop?.())
const animated = computed(() => !import.meta.client || !prefersStill())
</script>

<template>
  <canvas
    ref="canvas"
    class="overlay"
    :class="{ off: !showBoxes && !showTrail, animated }"
    :width="pixels.width"
    :height="pixels.height"
    aria-hidden="true"
  />
  <StageMiniCourt
    v-if="showCourt && replay"
    :replay="replay"
    :video="video"
    :colors="colors"
    :turned="leftIsAway"
    :names="courtNames"
    :class="{ left: corner === 'right', below: titled }"
  />
  <Transition name="touch">
    <div
      v-if="layers.on && current && !titled && !over"
      :key="current.id"
      class="touch"
      :style="currentSide ? { borderColor: colors[currentSide] } : undefined"
    >
      <strong>{{ current.label }}</strong
      ><span v-if="layers.names && current.name"
        ><b>{{ current.jersey }}</b
        >{{ current.name }}</span
      ><span v-else-if="currentSide && teams">{{ teams[currentSide].name }}</span
      ><em v-if="current.kmh">約 {{ current.kmh }} km/h</em>
    </div>
  </Transition>
</template>

<style scoped>
.overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.overlay.animated {
  transition: opacity var(--layer);
}
.touch {
  position: absolute;
  z-index: 2;
  bottom: 5%;
  left: 2.9%;
  display: flex;
  align-items: center;
  gap: 1em;
  padding: 0.5em 0.9em;
  border-left: 0.2em solid #ffffff80;
  border-radius: 3px;
  background: #14171cf2;
  color: var(--chalk);
  font-size: var(--touch-size, 31px);
  font-weight: 600;
  white-space: nowrap;
}
.touch span {
  color: #dfe4ea;
  font-weight: 500;
}
.touch b {
  margin-right: 0.4em;
}
.touch em {
  color: var(--ball);
  font-style: normal;
}
.touch-enter-active {
  transition: opacity 0.12s linear;
}
.touch-leave-active {
  display: none;
}
.touch-enter-from {
  opacity: 0;
}
.overlay.off {
  opacity: 0;
}
</style>
