<script setup lang="ts">
import type { CoachMatchState } from '~/lib/coachDomain'
import { rosterPositionLabel } from '~/lib/rosterPositions'
import type { RosterPosition } from '~/lib/coreDomain'
import { rallyClipUrl, type StagePlayerCard } from '~/utils/stagePresentation'

const props = defineProps<{ match: CoachMatchState['match']; player: StagePlayerCard }>()

const home = computed(() => props.match.teams[0]?.id === props.player.teamId)
const team = computed(() => props.match.teams.find(item => item.id === props.player.teamId))
const position = computed(() =>
  props.player.position === 'UNSPECIFIED'
    ? ''
    : (rosterPositionLabel(props.player.position as RosterPosition).split(' · ')[1] ?? ''),
)
const stats = computed(() => {
  const { player } = props
  const percent = (value: number | null) => (value === null ? null : Math.round(value * 100))
  return [
    { label: '擊球', value: player.total, unit: '' },
    { label: '殺球', value: player.spikes, unit: '' },
    { label: '殺球成功率', value: player.spikes ? percent(player.spikeRate) : null, unit: '%' },
    { label: '最快殺球（約）', value: player.topSpikeKmh, unit: 'km/h' },
    { label: '發球', value: player.serves, unit: '' },
    { label: '最快發球（約）', value: player.topServeKmh, unit: 'km/h' },
    { label: '接球', value: player.receives, unit: '' },
    { label: '舉球', value: player.sets, unit: '' },
    { label: '攔網', value: player.blocks, unit: '' },
  ]
    .filter(item => item.value)
    .slice(0, 6)
})

const LEAD_SECONDS = 1.6
const TAIL_SECONDS = 1.8
const clip = computed(() => {
  const rally = props.match.rallies.find(item => item.id === props.player.highlight?.rallyId)
  return rally ? rallyClipUrl(rally) : null
})
/** The panel shows part of the picture: aim it at the end where the player hits. */
const aim = computed(() => 15 + 70 * Math.min(1, Math.max(0, props.player.highlight?.along ?? 0.5)))
const start = computed(() => Math.max(0, (props.player.highlight?.atSeconds ?? 0) - LEAD_SECONDS))
function rewind(event: Event) {
  const video = event.target as HTMLVideoElement
  video.currentTime = start.value
  void video.play().catch(() => undefined)
}
function loop(event: Event) {
  const video = event.target as HTMLVideoElement
  if (video.currentTime > (props.player.highlight?.atSeconds ?? 0) + TAIL_SECONDS) rewind(event)
}
const nameSize = computed(() =>
  Math.min(132, Math.max(58, 2100 / Math.max(1, props.player.name.length))),
)
</script>

<template>
  <div class="player" :class="{ away: !home }">
    <video
      v-if="clip"
      class="player__video"
      :style="{ objectPosition: `${aim}% 50%` }"
      :src="clip"
      muted
      playsinline
      @loadedmetadata="rewind"
      @timeupdate="loop"
      @ended="rewind"
    />
    <div class="player__panel" />
    <div class="player__number">{{ player.jersey }}</div>
    <div class="player__head">
      <span
        >{{ team?.name }}<template v-if="position"> / {{ position }}</template></span
      >
      <h1 :style="{ fontSize: `${nameSize}px` }">
        <i v-for="(word, index) in player.name.split(' ')" :key="index"
          ><b :style="{ animationDelay: `${0.45 + index * 0.09}s` }">{{ word }}</b></i
        >
      </h1>
    </div>
    <dl v-if="stats.length" class="player__stats">
      <div
        v-for="(stat, index) in stats"
        :key="stat.label"
        :style="{ animationDelay: `${0.8 + index * 0.08}s` }"
      >
        <dt>{{ stat.label }}</dt>
        <dd>
          <BitsCountUp :to="stat.value ?? 0" :delay="0.9 + index * 0.08" :duration="1.1" /><small
            v-if="stat.unit"
            >{{ stat.unit }}</small
          >
        </dd>
      </div>
    </dl>
    <p v-else class="player__none">這場還沒有擊球紀錄</p>
    <div v-if="player.routes.length" class="player__court">
      <span>{{ player.spikes ? '殺球路線' : '發球路線' }}<em>亮色為得分</em></span>
      <StageCourt :routes="player.routes" color="var(--team)" :delay="1.5" />
    </div>
  </div>
</template>

<style scoped>
.player {
  --team: var(--home);
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.player.away {
  --team: var(--away);
}
.player__video {
  position: absolute;
  top: 0;
  right: 0;
  width: 1290px;
  height: 100%;
  object-fit: cover;
}
.player__panel {
  position: absolute;
  inset: 0;
  background: #0b111b;
  clip-path: polygon(0 0, 1130px 0, 860px 100%, 0 100%);
  animation: slab 0.6s cubic-bezier(0.7, 0, 0.2, 1) both;
}
.player__panel::after {
  position: absolute;
  inset: 0;
  background: var(--team);
  clip-path: polygon(1096px 0, 1130px 0, 860px 100%, 826px 100%);
  content: '';
}
.player__number {
  position: absolute;
  top: -72px;
  left: 60px;
  color: var(--team);
  font-size: 560px;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1;
  opacity: 0.34;
  animation: slam 0.55s 0.25s cubic-bezier(0.2, 0.9, 0.2, 1) both;
}
.player__head {
  position: absolute;
  top: 300px;
  left: 90px;
  width: 860px;
}
.player__head span {
  color: #ffd60a;
  font-size: 40px;
  font-weight: 700;
}
.player__head h1 {
  display: flex;
  flex-wrap: wrap;
  column-gap: 0.24em;
  margin: 6px 0 0;
  font-weight: 800;
  line-height: 0.98;
}
.player__head h1 i {
  overflow: hidden;
  padding-bottom: 0.14em;
  font-style: normal;
}
.player__head h1 b {
  display: block;
  font-weight: 800;
  animation: rise 0.55s cubic-bezier(0.2, 0.9, 0.2, 1) both;
}
.player__stats {
  position: absolute;
  bottom: 84px;
  left: 90px;
  width: 760px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 34px 26px;
  margin: 0;
}
.player__stats div {
  padding-top: 12px;
  border-top: 4px solid var(--team);
  animation: rise 0.5s cubic-bezier(0.2, 0.9, 0.2, 1) both;
}
.player__stats dt {
  color: #b9c4d1;
  font-size: 27px;
  font-weight: 600;
}
.player__stats dd {
  margin: 0;
  font-size: 104px;
  font-weight: 700;
  line-height: 1.02;
}
.player__stats small {
  margin-left: 8px;
  color: #dbe3ec;
  font-size: 34px;
}
.player__none {
  position: absolute;
  bottom: 120px;
  left: 90px;
  margin: 0;
  color: #b9c4d1;
  font-size: 42px;
}
.player__court {
  position: absolute;
  right: 56px;
  bottom: 56px;
  width: 700px;
  padding: 18px 0 0;
  border-radius: 10px;
  background: #0b111bdb;
  animation: rise 0.5s 1.2s cubic-bezier(0.2, 0.9, 0.2, 1) both;
}
.player__court span {
  display: flex;
  justify-content: space-between;
  padding: 0 30px;
  font-size: 32px;
  font-weight: 700;
}
.player__court em {
  color: #b9c4d1;
  font-size: 24px;
  font-style: normal;
  font-weight: 500;
}
@keyframes slab {
  from {
    transform: translateX(-100%);
  }
}
@keyframes slam {
  from {
    opacity: 0;
    transform: scale(1.7);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(70px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .player * {
    animation-duration: 1ms !important;
    animation-delay: 0s !important;
  }
}
</style>
