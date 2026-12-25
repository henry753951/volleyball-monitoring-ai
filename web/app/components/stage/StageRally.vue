<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageClipState, StageLayers, TeamColors } from '~/lib/stageLink'
import { stageSheets } from '~/utils/stageHighlights'
import { rallyHits } from '~/utils/stageRally'
import { rallyClipUrl, stageTeams } from '~/utils/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  rallyId: string
  /** On screen. Before that the clip is loaded and stands on its first frame. */
  playing: boolean
  layers: StageLayers
  colors: TeamColors
  level: number
  /** The whole clip is stored on this computer before it plays. */
  stored?: boolean
  /** The big screen is loading this clip already. */
  wait?: boolean
  still?: boolean
}>()
const emit = defineEmits<{
  state: [value: Exclude<StageClipState, 'none'>]
  progress: [value: number]
  decided: []
  ended: []
}>()

const rally = computed(() => props.match.rallies.find(item => item.id === props.rallyId) ?? null)
const url = computed(() => (rally.value ? rallyClipUrl(rally.value) : null))
const replay = useStageReplay(() => props.rallyId)
const video = useTemplateRef<HTMLVideoElement>('video')
const ballMark = useTemplateRef<SVGCircleElement>('ballMark')
const clip = useStageVideo(
  () => video.value,
  () => url.value,
  { part: () => ({ from: 0, to: null }), stored: props.stored, wait: () => props.wait },
)
const duration = ref(0)
/** The number of touches so far. The ball itself is moved without drawing the page again. */
const count = ref(0)
const finished = ref(false)
const HOLD_MS = 3_400
let frame = 0
let holdTimer: ReturnType<typeof setTimeout> | undefined

watch(clip.state, value => emit('state', value), { immediate: true })
watch(clip.progress, value => emit('progress', value))
watch(
  [() => props.playing, video],
  ([playing, element]) => {
    if (!element) return
    if (playing && !finished.value) {
      void element.play().catch(() => undefined)
      if (!frame) frame = requestAnimationFrame(tick)
    } else element.pause()
  },
  { flush: 'post' },
)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  clearTimeout(holdTimer)
})

const teams = computed(() => stageTeams(props.match))
const sideOf = (teamId: string | null | undefined) =>
  !teamId || !teams.value ? null : teamId === teams.value.home.id ? 'home' : 'away'
const teamOfPlayer = computed(
  () => new Map((props.analytics?.players ?? []).map(item => [item.roster_entry_id, item.team_id])),
)
const hits = computed(() => rallyHits(replay.value, teamOfPlayer.value))
const current = computed(() => hits.value[count.value - 1] ?? null)
const winner = computed(() => sideOf(rally.value?.scoring_team_id))
const result = computed(() =>
  stageSheets(props.match)
    .flatMap(sheet => sheet.points)
    .find(point => point.rallyId === props.rallyId),
)

const LINE_LEFT = 64
const LINE_WIDTH = 1792
const LINE_Y = 938
const PIXELS_PER_METRE = 58
const x = (at: number) => LINE_LEFT + (at / Math.max(0.1, duration.value)) * LINE_WIDTH
/** Between two touches a ball falls freely, so the time between them is its height. */
const flights = computed(() =>
  hits.value.slice(1).map((hit, index) => {
    const from = hits.value[index]!
    const time = hit.at - from.at
    return {
      from: from.at,
      to: hit.at,
      top: Math.min(130, (9.8 * time * time * PIXELS_PER_METRE) / 8),
    }
  }),
)
const arcs = computed(() =>
  flights.value.map(
    flight =>
      `M${x(flight.from)} ${LINE_Y}Q${(x(flight.from) + x(flight.to)) / 2} ${LINE_Y - flight.top * 2} ${x(flight.to)} ${LINE_Y}`,
  ),
)
function ballAt(at: number) {
  const flight = flights.value.find(item => at >= item.from && at < item.to)
  if (!flight) return { x: x(at), y: LINE_Y }
  const share = (at - flight.from) / (flight.to - flight.from)
  return { x: x(at), y: LINE_Y - flight.top * 4 * share * (1 - share) }
}
function place() {
  const at = video.value?.currentTime ?? 0
  const touches = hits.value.filter(hit => hit.at <= at + 0.04).length
  if (touches !== count.value) count.value = touches
  const ball = ballAt(at)
  ballMark.value?.setAttribute('transform', `translate(${ball.x} ${ball.y})`)
}
function tick() {
  frame = 0
  place()
  if (props.playing && !finished.value) frame = requestAnimationFrame(tick)
}
watch([hits, duration, () => props.layers], place, { flush: 'post' })
const plateX = computed(() =>
  current.value ? Math.min(1_260, Math.max(48, x(current.value.at) - 30)) : 48,
)

function failed() {
  if (clip.state.value === 'loading') clip.onError()
  else finish()
}
function finish() {
  if (finished.value || !props.playing || props.still) return
  finished.value = true
  emit('decided')
  holdTimer = setTimeout(() => emit('ended'), HOLD_MS)
}
useStalledVideo(() => video.value, {
  playing: () => props.playing && !finished.value,
  patienceMs: 7_000,
  onStalled: finish,
})
</script>

<template>
  <div class="rally">
    <video
      v-if="clip.src.value"
      ref="video"
      :src="clip.src.value"
      muted
      playsinline
      preload="auto"
      @loadedmetadata="duration = ($event.target as HTMLVideoElement).duration"
      @ended="finish"
      @error="failed"
    />
    <StageOverlay
      v-if="!still"
      :rally-id="rallyId"
      :match="match"
      :analytics="analytics"
      :video="video"
      :layers="layers"
      :colors="colors"
      :level="level"
      :wanted="clip.state.value === 'ready'"
    />
    <template v-if="hits.length && duration">
      <Transition name="line">
        <div v-if="layers.on && layers.ball && !finished" class="rally__track">
          <div class="rally__shade" />
          <svg viewBox="0 0 1920 1080" aria-hidden="true">
            <path class="rally__line" :d="`M${LINE_LEFT} ${LINE_Y}H${LINE_LEFT + LINE_WIDTH}`" />
            <path
              v-for="(arc, index) in arcs"
              :key="index"
              class="rally__arc"
              :class="{ flown: index < count - 1 }"
              :d="arc"
            />
            <circle
              v-for="(hit, index) in hits"
              :key="hit.id"
              class="rally__hit"
              :class="{ done: index < count }"
              :cx="x(hit.at)"
              :cy="LINE_Y"
              r="6"
            />
            <circle ref="ballMark" class="rally__ball" r="12" />
          </svg>
        </div>
      </Transition>
      <Transition name="touch">
        <div
          v-if="layers.on && current && !finished"
          :key="current.id"
          class="rally__touch"
          :class="sideOf(current.teamId)"
          :style="{ left: `${plateX}px` }"
        >
          <strong>{{ current.label }}</strong
          ><span v-if="layers.names && current.name"
            ><b>{{ current.jersey }}</b
            >{{ current.name }}</span
          ><em v-if="current.kmh">約 {{ current.kmh }} km/h</em>
        </div>
      </Transition>
    </template>
    <Transition name="point">
      <div v-if="finished && winner && teams" class="rally__point" :class="winner">
        <StageFit :text="teams[winner].name" :size="52" :width="620" :weight="720" :widest="104" />
        <span>得分</span>
        <b v-if="result">{{ result.home }}<i />{{ result.away }}</b>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.rally,
.rally video,
.rally__track,
.rally svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.rally video {
  object-fit: cover;
}
.rally__shade {
  position: absolute;
  inset: 760px 0 0;
  background: linear-gradient(transparent, #0b0d10d9 75%);
}
.rally__line {
  stroke: #ffffff80;
  stroke-width: 2;
}
.rally__arc {
  fill: none;
  stroke: #ffffff47;
  stroke-width: 2;
}
.rally__arc.flown {
  stroke: #ffffffd9;
  stroke-width: 3;
}
.rally__hit {
  fill: var(--ink);
  stroke: var(--chalk);
  stroke-width: 2.5;
}
.rally__hit.done {
  fill: var(--chalk);
}
.rally__ball {
  fill: var(--ball);
}
.home {
  --kit: var(--home);
}
.away {
  --kit: var(--away);
}
.rally__touch {
  position: absolute;
  top: 966px;
  height: 64px;
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 0 26px 0 22px;
  border-left: 5px solid var(--kit, #ffffff80);
  border-radius: 3px;
  background: #14171cf2;
  color: var(--chalk);
  font-size: 31px;
  font-weight: 600;
  white-space: nowrap;
}
.rally__touch strong {
  font-weight: 700;
}
.rally__touch span {
  display: flex;
  gap: 12px;
  color: #dfe4ea;
  font-weight: 500;
}
.rally__touch b {
  color: var(--chalk);
  font-weight: 720;
}
.rally__touch em {
  color: var(--ball);
  font-style: normal;
}
.rally__point {
  position: absolute;
  bottom: 48px;
  left: 48px;
  width: fit-content;
  min-width: 640px;
  max-width: 1100px;
  height: 104px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 0 36px 0 32px;
  border-left: 5px solid var(--kit);
  border-radius: 3px;
  background: #14171cf2;
}
.rally__point > span:not(.fit) {
  font-size: 34px;
  font-weight: 500;
}
.rally__point b {
  display: flex;
  align-items: center;
  gap: 22px;
  margin-left: auto;
  padding-left: 30px;
  font-size: 64px;
  font-stretch: 94%;
  font-weight: 740;
  line-height: 1;
}
.rally__point i {
  width: 2px;
  height: 44px;
  background: #ffffff4d;
}
.line-enter-active,
.line-leave-active {
  transition: opacity var(--layer);
}
.line-enter-from,
.line-leave-to {
  opacity: 0;
}
.touch-enter-active {
  transition: clip-path var(--board-in);
}
.touch-leave-active {
  display: none;
}
.touch-enter-from {
  clip-path: inset(0 100% 0 0);
}
.touch-enter-to {
  clip-path: inset(0);
}
.point-enter-active {
  transition: clip-path var(--plate) var(--board-delay);
}
.point-enter-from {
  clip-path: inset(0 100% 0 0);
}
.point-enter-to {
  clip-path: inset(0);
}
</style>
