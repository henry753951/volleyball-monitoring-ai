<script setup lang="ts">
import {
  createCoachDomainClient,
  type CoachMatchState,
  type CoachRallyReplay,
} from '~/lib/coachDomain'
import { createGraphQLTransport } from '~/lib/coreDomain'
import { replayBallEventKindLabel } from '~/utils/replayBallEventPresentation'
import { eventSpeedKmh, rallyClipUrl, type StageRoute } from '~/utils/stagePresentation'

const props = defineProps<{ match: CoachMatchState['match']; rallyId: string }>()
const emit = defineEmits<{ ended: []; decided: [] }>()

const rally = computed(() => props.match.rallies.find(item => item.id === props.rallyId) ?? null)
const url = computed(() => (rally.value ? rallyClipUrl(rally.value) : null))
const replay = shallowRef<CoachRallyReplay | null>(null)
const seconds = ref(0)
const finished = ref(false)
const video = useTemplateRef<HTMLVideoElement>('video')
let frame = 0

const HOLD_MS = 3_200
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
    // The picture still plays; only the hit captions are missing.
  }
})
onUnmounted(() => {
  cancelAnimationFrame(frame)
  clearTimeout(holdTimer)
})

const hits = computed(() => {
  const events = replay.value?.analysis?.contact_events ?? []
  return events.map(event => {
    const evidence = event.detection_evidence as { ball_3d?: { speed_after_mps?: number } } | null
    const speed = evidence?.ball_3d?.speed_after_mps ?? null
    const trackId = event.actors[0]?.track_id
    const identity =
      event.ball_event?.actor ??
      replay.value?.analysis?.tracks.find(track => track.track_id === trackId)?.identity ??
      null
    const label = replayBallEventKindLabel(events, event)
    return {
      id: event.key_point_id,
      at: Number(event.anchor_time_us) / 1_000_000,
      label: label === 'HIT' ? '擊球' : label,
      jersey: identity?.jersey_number ?? null,
      name: identity?.name ?? null,
      // Spikes are measured far too slow, so only serves show a speed.
      kmh:
        label === '發球' ? eventSpeedKmh({ ball_3d: { height_m: null, speed_mps: speed } }) : null,
    }
  })
})
const current = computed(() => hits.value.findLast(hit => hit.at <= seconds.value + 0.05) ?? null)
const count = computed(() => hits.value.filter(hit => hit.at <= seconds.value + 0.05).length)
const routes = computed<StageRoute[]>(() =>
  (replay.value?.analysis?.paths ?? []).flatMap(path => {
    const hit = hits.value.find(item => item.id === path.start_key_point_id)
    const start = path.start_court_positions[0]?.court_pos
    const end = path.end_court_positions[0]?.court_pos
    return hit && hit.id === current.value?.id && start && end ? [{ start, end, won: true }] : []
  }),
)
const winner = computed(
  () => props.match.teams.find(team => team.id === rally.value?.scoring_team_id) ?? null,
)
const color = computed(() =>
  winner.value?.id === props.match.teams[0]?.id ? 'var(--home)' : 'var(--away)',
)

function finish() {
  if (finished.value) return
  finished.value = true
  emit('decided')
  holdTimer = setTimeout(() => emit('ended'), HOLD_MS)
}
</script>

<template>
  <div class="rally" :style="{ '--win': color }">
    <video
      v-if="url"
      ref="video"
      :src="url"
      autoplay
      muted
      playsinline
      @ended="finish"
      @error="finish"
    />
    <div class="rally__shade" />
    <div class="rally__title">
      <strong>精彩回放</strong
      ><span v-if="rally"
        >第 {{ rally.display_set_number }} 局 · 第 {{ rally.display_ordinal }} 回合</span
      >
    </div>
    <div v-if="routes.length && !finished" class="rally__court">
      <StageCourt :key="current?.id" :routes="routes" color="#ffd60a" :duration="0.5" />
    </div>
    <Transition name="hit" mode="out-in">
      <div v-if="current && !finished" :key="current.id" class="rally__hit">
        <em>{{ count }}</em>
        <strong>{{ current.label }}</strong>
        <span v-if="current.name"
          ><b>{{ current.jersey }}</b
          >{{ current.name }}</span
        >
        <i v-if="current.kmh"
          >約 <BitsCountUp :to="current.kmh" :duration="0.6" /><small>km/h</small></i
        >
      </div>
    </Transition>
    <Transition name="point">
      <div v-if="finished && winner" class="rally__point">
        <span>{{ winner.name }}</span
        ><strong>得分</strong>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.rally,
.rally video,
.rally__shade {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.rally video {
  object-fit: cover;
}
.rally__shade {
  background: linear-gradient(#070b1200 62%, #070b12d9);
}
.rally__title {
  position: absolute;
  top: 48px;
  right: 56px;
  display: grid;
  justify-items: end;
  padding: 16px 26px;
  border-radius: 6px;
  background: #070b12d9;
}
.rally__title strong {
  color: #ffd60a;
  font-size: 40px;
  font-weight: 700;
}
.rally__title span {
  color: #dbe3ec;
  font-size: 26px;
  font-weight: 600;
}
.rally__court {
  position: absolute;
  right: 40px;
  bottom: 36px;
  width: 470px;
  height: 275px;
  border-radius: 10px;
  background: #070b12c7;
}
.rally__hit {
  position: absolute;
  bottom: 60px;
  left: 56px;
  height: 108px;
  display: flex;
  align-items: stretch;
  overflow: hidden;
  border-radius: 6px;
  background: #070b12eb;
  color: #fff;
}
.rally__hit > * {
  display: flex;
  align-items: center;
}
.rally__hit em {
  width: 84px;
  justify-content: center;
  background: #ffffff1a;
  font-size: 52px;
  font-style: normal;
  font-weight: 600;
}
.rally__hit strong {
  padding: 0 34px;
  background: #ffd60a;
  color: #070b12;
  font-size: 54px;
  font-weight: 800;
}
.rally__hit span {
  gap: 18px;
  padding: 0 32px;
  font-size: 44px;
  font-weight: 600;
}
.rally__hit b {
  color: #ffd60a;
  font-size: 58px;
}
.rally__hit i {
  gap: 10px;
  padding: 0 34px;
  border-left: 1px solid #ffffff33;
  font-size: 56px;
  font-style: normal;
  font-weight: 700;
}
.rally__hit small {
  font-size: 28px;
}
.rally__point {
  position: absolute;
  inset: auto 0 0;
  height: 236px;
  display: flex;
  align-items: center;
  gap: 48px;
  padding: 0 90px;
  background: var(--win);
  color: #fff;
}
.rally__point span {
  font-size: 128px;
  font-weight: 800;
  line-height: 1;
}
.rally__point strong {
  font-size: 92px;
  font-weight: 800;
}
.hit-enter-active {
  transition:
    transform 0.32s cubic-bezier(0.2, 0.9, 0.2, 1),
    opacity 0.2s;
}
.hit-leave-active {
  transition: opacity 0.1s;
}
.hit-enter-from {
  opacity: 0;
  transform: translateX(-90px);
}
.hit-leave-to {
  opacity: 0;
}
.point-enter-active {
  transition: clip-path 0.55s cubic-bezier(0.7, 0, 0.2, 1);
}
.point-enter-from {
  clip-path: inset(0 100% 0 0);
}
.point-enter-to {
  clip-path: inset(0);
}
</style>
