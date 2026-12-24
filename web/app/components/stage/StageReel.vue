<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageScene } from '~/lib/stageLink'
import { STAGE_WIDTH } from '~/lib/stageMotion'
import {
  MOMENT_LABELS,
  REEL_LABELS,
  stageMoments,
  stageReel,
  type StageMoment,
} from '~/utils/stageHighlights'
import { rallyClipUrl } from '~/utils/stagePresentation'
import type StageCurtain from './StageCurtain.vue'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  scene: Extract<StageScene, { kind: 'reel' }>
  still?: boolean
}>()
const emit = defineEmits<{ ready: []; ended: []; moment: [value: StageMoment | null] }>()

const CLOSED = [0, 0] as const
const FULL = [0, STAGE_WIDTH] as const
/** A clip that does not load must not stop the reel. */
const PATIENCE_MS = 6_000

/** Fixed when the reel starts, so a rally that is analysed meanwhile cannot shift it. */
const moments = stageReel(stageMoments(props.match, props.analytics), props.scene).flatMap(
  moment => {
    const rally = props.match.rallies.find(item => item.id === moment.rallyId)
    const src = rally ? rallyClipUrl(rally) : null
    return src ? [{ ...moment, src }] : []
  },
)
const index = ref(0)
/** The next clip waits behind the current one, so the change never shows a loading picture. */
const loaded = computed(() =>
  moments.map((moment, at) => ({ at, moment })).slice(index.value, index.value + 2),
)
const ready = new Set<number>()
const onScreen = ref(0)
type Curtain = InstanceType<typeof StageCurtain>
const curtains = new Map<number, Curtain>()
let waiting: ReturnType<typeof setTimeout> | undefined
let wanted: number | null = null

const current = computed(() => moments[onScreen.value] ?? null)
watch(current, moment => emit('moment', moment), { immediate: true })
const title = computed(() =>
  props.scene.setNumber === null
    ? REEL_LABELS[props.scene.reel]
    : `第 ${props.scene.setNumber} 局${REEL_LABELS[props.scene.reel]}`,
)

function isReady(at: number) {
  ready.add(at)
  if (at === 0) emit('ready')
  if (wanted === at) void bring(at)
}
async function bring(at: number) {
  clearTimeout(waiting)
  wanted = null
  onScreen.value = at
  await curtains.get(at)?.move(CLOSED, FULL)
  index.value = at
}
function next(at: number) {
  if (at !== onScreen.value) return
  const following = at + 1
  if (following >= moments.length) {
    emit('ended')
    return
  }
  if (ready.has(following)) void bring(following)
  else {
    wanted = following
    waiting = setTimeout(() => void bring(following), PATIENCE_MS)
  }
}
onMounted(() => {
  if (!moments.length) emit('ended')
})
onBeforeUnmount(() => clearTimeout(waiting))
</script>

<template>
  <div class="reel">
    <StageCurtain
      v-for="item in loaded"
      :key="item.at"
      :ref="node => (node ? curtains.set(item.at, node as Curtain) : curtains.delete(item.at))"
      :initial="item.at === 0 ? FULL : CLOSED"
      :still="still"
    >
      <StageClip
        :src="item.moment.src"
        :from="item.moment.from"
        :to="item.moment.to"
        :hit="item.moment.kind === 'long' ? undefined : item.moment.at"
        :active="item.at <= onScreen"
        @ready="isReady(item.at)"
        @done="next(item.at)"
      />
    </StageCurtain>
    <div class="reel__shade" />
    <div class="reel__title">
      <strong>{{ title }}</strong
      ><span aria-hidden="true"
        ><i v-for="(moment, at) in moments" :key="moment.rallyId" :class="{ on: at <= onScreen }"
      /></span>
    </div>
    <Transition name="lower" mode="out-in">
      <div v-if="current" :key="onScreen" class="reel__lower" :class="current.side">
        <b v-if="current.player">{{ current.player.jersey }}</b>
        <div>
          <strong v-if="current.kind === 'long'">{{ current.contacts }} 次觸球</strong>
          <strong v-else>{{ MOMENT_LABELS[current.kind] }}</strong>
          <StageFit
            v-if="current.player"
            :text="current.player.name"
            :size="50"
            :width="640"
            :weight="680"
            :widest="102"
          />
          <span v-else>{{ match.teams[current.side === 'home' ? 0 : 1]?.name }} 得分</span>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.reel {
  position: absolute;
  inset: 0;
  background: var(--ink);
}
.reel__shade {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(225deg, #0b0d1099, transparent 26%), linear-gradient(transparent 70%, #0b0d1099);
}
.reel__title {
  position: absolute;
  top: 48px;
  right: 56px;
  display: grid;
  justify-items: end;
  gap: 16px;
}
.reel__title strong {
  font-size: 38px;
  font-weight: 680;
  line-height: 1;
}
.reel__title span {
  display: flex;
  gap: 6px;
}
.reel__title i {
  width: 30px;
  height: 3px;
  background: #ffffff4d;
}
.reel__title i.on {
  background: var(--chalk);
}
.reel__lower {
  --kit: var(--home);
  position: absolute;
  bottom: 56px;
  left: 48px;
  height: 138px;
  display: flex;
  align-items: center;
  gap: 32px;
  padding: 0 48px 0 36px;
  border-left: 6px solid var(--kit);
  border-radius: 4px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--kit) 34%, #14171c), #14171cf2 60%);
  box-shadow:
    inset 0 1px #ffffff2e,
    0 30px 70px #00000080;
}
.reel__lower.away {
  --kit: var(--away);
}
.reel__lower b {
  font-size: 92px;
  font-stretch: 94%;
  font-weight: 740;
  line-height: 1;
}
.reel__lower div {
  display: grid;
  gap: 14px;
}
.reel__lower strong {
  color: #cfd6de;
  font-size: 27px;
  font-weight: 550;
  line-height: 1;
}
.reel__lower div > span {
  font-size: 50px;
  font-weight: 680;
  line-height: 1;
}
.lower-enter-active {
  transition: clip-path 0.55s 0.25s cubic-bezier(0.76, 0, 0.18, 1);
}
.lower-leave-active {
  transition: clip-path 0.22s ease-in;
}
.lower-enter-from,
.lower-leave-to {
  clip-path: inset(0 100% 0 0);
}
.lower-enter-to,
.lower-leave-from {
  clip-path: inset(0);
}
</style>
