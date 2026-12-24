<script setup lang="ts">
import type { CoachMatchState } from '~/lib/coachDomain'
import type { RosterPosition } from '~/lib/coreDomain'
import { rosterPositionLabel } from '~/lib/rosterPositions'
import { rallyClipUrl, type StagePlayerCard } from '~/utils/stagePresentation'
import { BOARD } from '~/lib/stageMotion'
import type StageCurtain from './StageCurtain.vue'

const props = defineProps<{
  match: CoachMatchState['match']
  player: StagePlayerCard
  points: number
  /** The director's monitors show the court only: that is what comes first. */
  still?: boolean
}>()

const PICTURE_MS = 7_500
const COURT_MS = 11_000
/** Long enough to see where the balls went before the clip covers them. */
const FIRST_COURT_MS = 5_500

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
/** The clip plays only while it can be seen. */
const plays = ref(false)

let timer: ReturnType<typeof setTimeout> | undefined
const openedAt = Date.now()
/** Court and legend go when the clip starts to open: nothing of them may lie on top of it. */
async function openPicture() {
  plays.value = true
  showsCourt.value = false
  if (props.player.routes.length) timer = setTimeout(() => void openCourt(), PICTURE_MS)
  await curtain.value?.fade(1)
}
async function openCourt() {
  showsCourt.value = true
  timer = setTimeout(() => void openPicture(), COURT_MS)
  await curtain.value?.fade(0)
  if (showsCourt.value) plays.value = false
}
function onState(state: string) {
  if (state !== 'ready' || timer) return
  const wait = props.player.routes.length ? FIRST_COURT_MS - (Date.now() - openedAt) : 0
  timer = setTimeout(() => void openPicture(), Math.max(0, wait))
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="player">
    <StageCurtain v-if="!still" ref="curtain" hidden>
      <div v-if="clip" class="player__picture">
        <StageClip
          :key="clip.url"
          :src="clip.url"
          :from="clip.from"
          :to="clip.to"
          :hit="clip.hit"
          :active="plays"
          :style="{ '--aim': clip.aim }"
          loop
          stored
          @state="onState"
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
        :style="{ animationDelay: `${BOARD.inDelay + index * BOARD.step}s` }"
      />
    </h1>
    <p v-if="position">{{ position }}</p>
    <dl v-if="stats.length">
      <div v-for="(stat, index) in stats" :key="stat.label" :style="{ '--i': index }">
        <dt>{{ stat.label }}</dt>
        <dd>
          <BitsCountUp :to="stat.value ?? 0" :delay="BOARD.inDelay" :duration="BOARD.count" /><small
            v-if="stat.unit"
            >{{ stat.unit }}</small
          >
        </dd>
      </div>
    </dl>
    <p v-else class="player__none">這場還沒有紀錄</p>
    <Transition name="key">
      <div v-if="showsCourt && player.routes.length" class="player__key">
        <strong>{{ caption }}</strong
        ><span><i />得分</span><span class="lost"><i />其他</span>
      </div>
    </Transition>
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
  background: linear-gradient(90deg, #0b0d10d9, transparent 46%);
}
.player__number {
  position: absolute;
  top: 178px;
  left: 98px;
  color: var(--chalk);
  animation: up var(--board-in) var(--board-delay) both;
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
  animation: up var(--board-in) both;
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
  animation: up var(--board-in) var(--board-delay) both;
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
  animation: up var(--board-in) calc(var(--board-delay) + var(--i) * var(--board-step)) both;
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
  animation: up var(--board-in) var(--board-delay) both;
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
.key-leave-active {
  transition: opacity var(--plate-out);
}
.key-leave-to {
  opacity: 0;
}
@keyframes up {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
}
</style>
