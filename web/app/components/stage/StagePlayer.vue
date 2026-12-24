<script setup lang="ts">
import type { CoachMatchState } from '~/lib/coachDomain'
import type { RosterPosition } from '~/lib/coreDomain'
import { rosterPositionLabel } from '~/lib/rosterPositions'
import { rallyClipUrl, type StagePlayerCard } from '~/utils/stagePresentation'
import type StageCurtain from './StageCurtain.vue'

const props = defineProps<{
  match: CoachMatchState['match']
  player: StagePlayerCard
  points: number
  still?: boolean
}>()

const PICTURE_MS = 7_500
const COURT_MS = 11_000

const position = computed(() =>
  props.player.position === 'UNSPECIFIED'
    ? ''
    : (rosterPositionLabel(props.player.position as RosterPosition).split(' · ')[1] ?? ''),
)
/** Western names take a line each; a Chinese name stays in one piece. */
const nameLines = computed(() => props.player.name.trim().split(/\s+/).slice(0, 3))
const stats = computed(() => {
  const { player } = props
  const percent = player.spikeRate === null ? null : Math.round(player.spikeRate * 100)
  return [
    { label: '得分', value: props.points, unit: '' },
    { label: '殺球', value: player.spikes, unit: '' },
    { label: '殺球成功', value: player.spikes ? percent : null, unit: '%' },
    { label: '最快發球', value: player.topServeKmh, unit: 'km/h' },
    { label: '接球', value: player.receives, unit: '' },
    { label: '發球', value: player.serves, unit: '' },
  ]
    .filter(stat => stat.value)
    .slice(0, 3)
})

const clip = computed(() => {
  const highlight = props.player.highlight
  const rally = props.match.rallies.find(item => item.id === highlight?.rallyId)
  const url = rally ? rallyClipUrl(rally) : null
  return url && highlight
    ? {
        url,
        hit: highlight.atSeconds,
        from: Math.max(0, highlight.atSeconds - 1.8),
        to: highlight.atSeconds + 1.8,
        aim: `${15 + 70 * Math.min(1, Math.max(0, highlight.along))}% 50%`,
      }
    : null
})
const curtain = useTemplateRef<InstanceType<typeof StageCurtain>>('curtain')
const caption = computed(() => (props.player.spikes ? '殺球路線' : '發球路線'))
/** The court is there from the start, so a clip that does not load leaves no empty screen. */
const showsCourt = ref(true)
const emit = defineEmits<{ court: [shown: boolean] }>()
watch(showsCourt, shown => emit('court', shown), { immediate: true })

let timer: ReturnType<typeof setTimeout> | undefined
/** The camera pulls focus between the player's best moment and the court behind it. */
async function openPicture() {
  await curtain.value?.pull(0, 1)
  showsCourt.value = false
  if (props.player.routes.length) timer = setTimeout(() => void openCourt(), PICTURE_MS)
}
async function openCourt() {
  showsCourt.value = true
  await curtain.value?.pull(1, 0)
  timer = setTimeout(() => void openPicture(), COURT_MS)
}
function ready() {
  if (!timer) timer = setTimeout(() => void openPicture(), props.still ? 0 : 500)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="player">
    <StageCurtain ref="curtain" :initial="[0, 1920]" blurred :still="still">
      <div v-if="clip" class="player__picture">
        <StageClip
          :src="clip.url"
          :from="clip.from"
          :to="clip.to"
          :hit="clip.hit"
          :style="{ objectPosition: clip.aim }"
          loop
          @ready="ready"
        />
      </div>
    </StageCurtain>
    <div class="player__light" />
    <StageFit
      class="player__number"
      :text="player.jersey"
      :size="250"
      :width="470"
      :weight="780"
      :widest="104"
    />
    <h1>
      <StageFit
        v-for="(line, index) in nameLines"
        :key="line"
        :text="line"
        :size="nameLines.length > 1 ? 66 : 100"
        :width="560"
        :weight="700"
        :widest="102"
        :style="{ animationDelay: `${0.45 + index * 0.06}s` }"
      />
    </h1>
    <p v-if="position">{{ position }}</p>
    <dl v-if="stats.length">
      <div v-for="(stat, index) in stats" :key="stat.label" :style="{ '--i': index }">
        <dt>{{ stat.label }}</dt>
        <dd>
          <BitsCountUp :to="stat.value ?? 0" :delay="0.7" :duration="0.9" /><small
            v-if="stat.unit"
            >{{ stat.unit }}</small
          >
        </dd>
      </div>
    </dl>
    <p v-else class="player__none">這場還沒有紀錄</p>
    <div v-if="showsCourt && player.routes.length" class="player__key">
      <strong>{{ caption }}</strong
      ><span><i />得分</span><span class="lost"><i />其他</span>
    </div>
  </div>
</template>

<style scoped>
.player {
  position: absolute;
  inset: 0;
}
.player__picture {
  position: absolute;
  inset: 0 0 0 560px;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 26%);
  mask-image: linear-gradient(90deg, transparent, #000 26%);
}
.player__light {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(
      620px 640px at 60px 300px,
      color-mix(in srgb, var(--kit) 34%, transparent),
      transparent
    ),
    linear-gradient(90deg, #0b0d10d9, transparent 46%);
}
.player__number {
  position: absolute;
  top: 178px;
  left: 98px;
  background: linear-gradient(#fff 35%, #ffffff8c);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  animation: up 0.7s 0.35s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.player h1 {
  position: absolute;
  top: 456px;
  left: 110px;
  display: grid;
  gap: 8px;
  margin: 0;
}
.player h1 span {
  animation: up 0.7s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.player p {
  position: absolute;
  top: 636px;
  left: 110px;
  margin: 0;
  color: var(--mist);
  font-size: 30px;
  font-weight: 500;
  line-height: 1;
  animation: up 0.6s 0.6s both;
}
.player .player__none {
  top: 880px;
}
.player dl {
  position: absolute;
  bottom: 92px;
  left: 110px;
  display: flex;
  margin: 0;
}
.player dl div {
  min-width: 128px;
  padding: 0 34px;
  border-left: 1px solid #ffffff33;
  animation: up 0.6s calc(0.6s + var(--i) * 0.07s) cubic-bezier(0.16, 1, 0.3, 1) both;
}
.player dl div:first-child {
  padding-left: 0;
  border: 0;
}
.player dt {
  color: var(--mist);
  font-size: 26px;
  font-weight: 500;
}
.player dd {
  margin: 8px 0 0;
  font-size: 88px;
  font-stretch: 92%;
  font-weight: 720;
  line-height: 1;
  white-space: nowrap;
}
.player small {
  margin-left: 5px;
  color: var(--mist);
  font-size: 30px;
  font-weight: 500;
}
.player__key {
  position: absolute;
  top: 92px;
  right: 110px;
  height: 52px;
  display: flex;
  align-items: center;
  gap: 34px;
  font-size: 28px;
  font-weight: 500;
  animation: up 0.5s 0.6s both;
}
.player__key strong {
  font-size: 32px;
  font-weight: 650;
}
.player__key span {
  display: flex;
  align-items: center;
  gap: 12px;
}
.player__key i {
  width: 34px;
  height: 6px;
  border-radius: 3px;
  background: var(--kit);
}
.player__key .lost {
  color: var(--mist);
}
.player__key .lost i {
  height: 3px;
  background: #ffffff73;
}
@keyframes up {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
