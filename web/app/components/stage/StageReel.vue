<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageClipState, StageLayers, StageScene, TeamColors } from '~/lib/stageLink'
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
  /** On screen. Before that the first clip is loaded and stands still. */
  playing: boolean
  layers: StageLayers
  colors: TeamColors
  level: number
  /** Chosen as the next scene, but not taken yet. */
  early?: boolean
  /** The big screen is loading these clips already. */
  wait?: boolean
  /** The score stands in the corner of the title. */
  titledLow?: boolean
  still?: boolean
  /** Starts over instead of ending. */
  again?: boolean
}>()
const emit = defineEmits<{
  state: [value: Exclude<StageClipState, 'none'>]
  progress: [value: number]
  ended: []
  moment: [value: StageMoment | null]
  /** The point of the clip on screen is over. */
  decided: []
}>()

/** With no other clip ready the last picture stays for a while; then the reel is over. */
const PATIENCE_MS = 15_000
const AHEAD = 2

/** Fixed when the reel starts, so a rally that is analysed meanwhile cannot shift it. */
const moments = stageReel(stageMoments(props.match, props.analytics), props.scene).flatMap(
  moment => {
    const rally = props.match.rallies.find(item => item.id === moment.rallyId)
    const src = rally ? rallyClipUrl(rally) : null
    return src ? [{ ...moment, src }] : []
  },
)
type ClipState = Exclude<StageClipState, 'none'>
/** Places count on when the reel starts over, so every round has clips of its own. */
const states = reactive(new Map<number, ClipState>())
const unreadable = reactive(new Set<number>())
const onScreen = ref(0)
const momentAt = (place: number) => moments[place % moments.length] ?? null
/** What may follow the clip on screen, in order. */
const following = computed(() =>
  moments
    .map((_, step) => onScreen.value + 1 + step)
    .filter(
      place => (props.again || place < moments.length) && !unreadable.has(place % moments.length),
    ),
)
/** The clip below the one on screen; it goes once it is covered. */
const below = ref<number | null>(null)
/** The next clips wait behind the current one, so a change never shows a loading picture. */
const loaded = computed(() =>
  [
    ...(below.value === null ? [] : [below.value]),
    onScreen.value,
    ...following.value.slice(0, props.still ? 0 : AHEAD),
  ].flatMap(at => {
    const moment = momentAt(at)
    return moment ? [{ at, moment }] : []
  }),
)
type Curtain = InstanceType<typeof StageCurtain>
const curtains = new Map<number, Curtain>()
let waiting: ReturnType<typeof setTimeout> | undefined
/** The current clip is over and the next one has to come. */
let due = false

const current = computed(() => momentAt(onScreen.value))
watch(onScreen, () => emit('moment', current.value), { immediate: true })
const title = computed(() =>
  props.scene.setNumber === null
    ? REEL_LABELS[props.scene.reel]
    : `第 ${props.scene.setNumber} 局${REEL_LABELS[props.scene.reel]}`,
)

function onState(at: number, state: ClipState) {
  states.set(at, state)
  if (state === 'failed') unreadable.add(at % moments.length)
  if (!props.playing) void startWithReadable()
  if (due) advance()
}
/** The reel starts with the first clip that can be read. */
async function startWithReadable() {
  let first = onScreen.value
  while (first < moments.length - 1 && states.get(first) === 'failed') first += 1
  if (first !== onScreen.value) {
    onScreen.value = first
    await nextTick()
    curtains.get(first)?.set(1)
  }
  emit('state', states.get(first) ?? 'loading')
}
function advance() {
  if (!following.value.length) return over()
  const next = following.value.find(at => states.get(at) === 'ready')
  if (next === undefined) return
  // A clip that is still loading does not hold up one that is ready.
  due = false
  stands = false
  clearTimeout(waiting)
  void bring(next)
}
/** It has ended and stays on its last picture. */
let stands = false
function over() {
  due = false
  stands = true
  clearTimeout(waiting)
  emit('ended')
}
watch(
  () => props.again,
  again => {
    if (!again || !stands || !props.playing) return
    due = true
    advance()
  },
  { flush: 'post' },
)
async function bring(at: number) {
  below.value = onScreen.value
  onScreen.value = at
  await nextTick()
  await curtains.get(at)?.wipeIn()
  if (onScreen.value === at) below.value = null
}
function next(at: number) {
  if (at !== onScreen.value || due || !props.playing) return
  due = true
  waiting = setTimeout(over, PATIENCE_MS)
  advance()
}
// The preview shows only the first picture, and that one it loads by itself.
if (!props.still)
  prefetchClips(
    moments.map(moment => moment.src),
    'soon',
  )
onMounted(() => {
  if (!moments.length) emit('state', 'failed')
})
onBeforeUnmount(() => clearTimeout(waiting))
</script>

<template>
  <div class="reel">
    <StageCurtain
      v-for="item in loaded"
      :key="item.at"
      :ref="node => (node ? curtains.set(item.at, node as Curtain) : curtains.delete(item.at))"
      :hidden="item.at !== onScreen"
      :still="still"
    >
      <StageClip
        :src="item.moment.src"
        :from="item.moment.from"
        :to="item.moment.to"
        :hit="item.moment.kind === 'long' ? undefined : item.moment.at"
        :decided-at="item.moment.at"
        :active="playing && item.at <= onScreen"
        :stored="early || item.at !== onScreen"
        :wait="wait"
        :overlay="
          still
            ? null
            : {
                rallyId: item.moment.rallyId,
                match,
                analytics,
                layers,
                colors,
                level,
                only: item.moment.kind === 'long' ? null : item.moment,
              }
        "
        @state="onState(item.at, $event)"
        @progress="item.at === onScreen && emit('progress', $event)"
        @decided="item.at === onScreen && emit('decided')"
        @done="next(item.at)"
      />
    </StageCurtain>
    <div class="reel__shade" />
    <div class="reel__title" :class="{ low: titledLow }">
      <strong>{{ title }}</strong
      ><span aria-hidden="true"
        ><i
          v-for="(moment, at) in moments"
          :key="moment.rallyId"
          :class="{ on: at <= onScreen % moments.length }"
      /></span>
    </div>
    <Transition name="lower" mode="out-in">
      <div v-if="current" :key="onScreen" class="reel__lower" :class="current.side">
        <b v-if="current.player">{{ current.player.jersey }}</b>
        <div>
          <strong v-if="current.kind === 'long'">{{ current.contacts }} 次觸球</strong>
          <strong v-else
            >{{ MOMENT_LABELS[current.kind]
            }}<small v-if="current.touched">對方碰到但沒接起來</small></strong
          >
          <StageFit
            v-if="current.player"
            :text="current.player.name"
            :size="42"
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
.reel__title.low {
  top: 212px;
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
  height: 112px;
  display: flex;
  align-items: center;
  gap: 28px;
  padding: 0 40px 0 30px;
  border-left: 5px solid var(--kit);
  border-radius: 3px;
  background: #14171cf2;
}
.reel__lower.away {
  --kit: var(--away);
}
.reel__lower b {
  font-size: 72px;
  font-stretch: 94%;
  font-weight: 740;
  line-height: 1;
}
.reel__lower div {
  display: grid;
  gap: 10px;
}
.reel__lower strong {
  color: #cfd6de;
  font-size: 27px;
  font-weight: 550;
  line-height: 1;
}
.reel__lower small {
  margin-left: 18px;
  color: #aeb7c2;
  font-size: 23px;
  font-weight: 500;
}
.reel__lower div > span {
  font-size: 42px;
  font-weight: 680;
  line-height: 1;
}
.lower-enter-active {
  transition: clip-path var(--plate) var(--board-delay);
}
.lower-leave-active {
  transition: opacity var(--plate-out);
}
.lower-leave-to {
  opacity: 0;
}
.lower-enter-from {
  clip-path: inset(0 100% 0 0);
}
.lower-enter-to {
  clip-path: inset(0);
}
</style>
