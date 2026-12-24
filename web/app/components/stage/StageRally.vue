<script setup lang="ts">
import {
  createCoachDomainClient,
  type CoachMatchAnalytics,
  type CoachMatchState,
  type CoachRallyReplay,
} from '~/lib/coachDomain'
import { createGraphQLTransport } from '~/lib/coreDomain'
import { stageSheets } from '~/utils/stageHighlights'
import { rallyHits } from '~/utils/stageRally'
import { rallyClipUrl, stageTeams } from '~/utils/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  rallyId: string
}>()
const emit = defineEmits<{ ready: []; decided: []; ended: [] }>()

const rally = computed(() => props.match.rallies.find(item => item.id === props.rallyId) ?? null)
const url = computed(() => (rally.value ? rallyClipUrl(rally.value) : null))
const replay = shallowRef<CoachRallyReplay | null>(null)
const video = useTemplateRef<HTMLVideoElement>('video')
const seconds = ref(0)
const duration = ref(0)
const finished = ref(false)
const HOLD_MS = 3_400
let frame = 0
let holdTimer: ReturnType<typeof setTimeout> | undefined

onMounted(async () => {
  const tick = () => {
    if (video.value) seconds.value = video.value.currentTime
    frame = requestAnimationFrame(tick)
  }
  tick()
  try {
    replay.value = await createCoachDomainClient(createGraphQLTransport('/graphql')).rallyReplay(
      props.rallyId,
    )
  } catch {
    // The picture still plays; only the ball line is missing.
  }
})
onUnmounted(() => {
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
const count = computed(() => hits.value.filter(hit => hit.at <= seconds.value + 0.04).length)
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
const ball = computed(() => {
  const at = seconds.value
  const flight = flights.value.find(item => at >= item.from && at < item.to)
  if (!flight) return { x: x(at), y: LINE_Y }
  const share = (at - flight.from) / (flight.to - flight.from)
  return { x: x(at), y: LINE_Y - flight.top * 4 * share * (1 - share) }
})
const plateX = computed(() =>
  current.value ? Math.min(1_260, Math.max(48, x(current.value.at) - 30)) : 48,
)

function finish() {
  if (finished.value) return
  finished.value = true
  emit('decided')
  holdTimer = setTimeout(() => emit('ended'), HOLD_MS)
}
useStalledVideo(() => video.value, {
  playing: () => !finished.value,
  patienceMs: 7_000,
  onStalled: finish,
})
</script>

<template>
  <div class="rally">
    <video
      v-if="url"
      ref="video"
      :src="url"
      autoplay
      muted
      playsinline
      @loadedmetadata="duration = ($event.target as HTMLVideoElement).duration"
      @loadeddata="emit('ready')"
      @ended="finish"
      @error="finish"
    />
    <template v-if="hits.length && duration">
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
        <circle class="rally__ball" :cx="ball.x" :cy="ball.y" r="12" />
      </svg>
      <Transition name="touch">
        <div
          v-if="current && !finished"
          :key="current.id"
          class="rally__touch"
          :class="sideOf(current.teamId)"
          :style="{ left: `${plateX}px` }"
        >
          <strong>{{ current.label }}</strong
          ><span v-if="current.name"
            ><b>{{ current.jersey }}</b
            >{{ current.name }}</span
          ><em v-if="current.kmh">約 {{ current.kmh }} km/h</em>
        </div>
      </Transition>
    </template>
    <Transition name="point">
      <div v-if="finished && winner && teams" class="rally__point" :class="winner">
        <StageFit :text="teams[winner].name" :size="66" :width="900" :weight="720" :widest="104" />
        <span>得分</span>
        <b v-if="result">{{ result.home }}<i />{{ result.away }}</b>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.rally,
.rally video,
.rally svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.rally {
  background: var(--ink);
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
  background: linear-gradient(#22272eeb, #101317eb);
  box-shadow: inset 0 1px #ffffff24;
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
  right: 48px;
  bottom: 48px;
  left: 48px;
  height: 138px;
  display: flex;
  align-items: center;
  gap: 26px;
  padding: 0 44px 0 40px;
  border-left: 8px solid var(--kit);
  border-radius: 4px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--kit) 46%, #14171c), #14171cf2 46%);
  box-shadow:
    inset 0 1px #ffffff2e,
    0 30px 70px #00000080;
}
.rally__point > span:not(.fit) {
  font-size: 40px;
  font-weight: 500;
}
.rally__point b {
  display: flex;
  align-items: center;
  gap: 26px;
  margin-left: auto;
  font-size: 84px;
  font-stretch: 94%;
  font-weight: 740;
  line-height: 1;
}
.rally__point i {
  width: 2px;
  height: 56px;
  background: #ffffff4d;
}
.touch-enter-active {
  transition:
    transform 0.28s cubic-bezier(0.16, 1, 0.3, 1),
    clip-path 0.28s cubic-bezier(0.16, 1, 0.3, 1);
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
  transition: clip-path 0.6s cubic-bezier(0.76, 0, 0.18, 1);
}
.point-enter-from {
  clip-path: inset(0 100% 0 0);
}
.point-enter-to {
  clip-path: inset(0);
}
</style>
