<script setup lang="ts">
import { computed, provide } from 'vue'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type {
  StageClipState,
  StageControl,
  StageLayers,
  StageScene,
  StageTransport,
  TeamColors,
} from '~/lib/stage/stageLink'
import { STAGE_CORNER, STAGE_COVER } from '~/lib/stage/stageLink'
import {
  REEL_LABELS,
  stageMoments,
  stageReel,
  type StageMoment,
} from '~/utils/stage/stageHighlights'
import type { ReelRules } from '~/utils/director/reelRules'
import { PREVIEW_MOTION, useMotionSettings } from '~/composables/replay/useMotionSettings'
import { reelMotion } from '~/utils/replay/motionLayers'
import { isEarned } from '~/utils/replay/pointPlay'
import { rallyClipUrl } from '~/utils/stage/stagePresentation'
import type StageClipView from './StageClip.vue'
import type StageCurtain from './StageCurtain.vue'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  scene: Extract<StageScene, { kind: 'reel' }>
  /** Which rallies are kept for the best-of reel. */
  rules?: ReelRules
  /** On screen. Before that the first clip is loaded and stands still. */
  playing: boolean
  rate?: number
  layers: StageLayers
  colors: TeamColors
  level: number
  /** Chosen as the next scene, but not taken yet. */
  early?: boolean
  /** The big screen is loading these clips already. */
  wait?: boolean
  still?: boolean
  /** A local copy waits for the stage's transport before changing clips. */
  follower?: boolean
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
  closeUp: [visible: boolean]
}>()

// Everything in here goes by the choice for reels. The view of the match must not shine through.
const motion = useMotionSettings('stage')
provide(
  PREVIEW_MOTION,
  computed(() => reelMotion(motion.value)),
)

/** With no other clip ready the last picture stays for a while; then the reel is over. */
const PATIENCE_MS = 15_000
const AHEAD = 2

/** Fixed when the reel starts, so a rally that is analysed meanwhile cannot shift it. */
const moments = stageReel(
  stageMoments(props.match, props.analytics),
  props.scene,
  props.rules,
).flatMap(moment => {
  const rally = props.match.rallies.find(item => item.id === moment.rallyId)
  const src = rally ? rallyClipUrl(rally) : null
  return src ? [{ ...moment, src }] : []
})
type ClipState = Exclude<StageClipState, 'none'>
/** Places count on when the reel starts over, so every round has clips of its own. */
const states = reactive(new Map<number, ClipState>())
const unreadable = reactive(new Set<number>())
const onScreen = ref(0)
const closeUpClip = ref<number | null>(null)
const inCloseUp = computed(() => closeUpClip.value === onScreen.value)
/** From the highlight on, the plate and the result say whose moment it is. */
const told = ref(false)
watch(inCloseUp, visible => {
  if (visible) told.value = true
  emit('closeUp', visible)
})
/** The reel ends here. Going back means going on into one more round. */
const limit = ref(moments.length)
/** Asked for by the director; it comes as soon as it can play. */
const asked = ref<number | null>(null)
const momentAt = (place: number) => moments[place % moments.length] ?? null
/** What may follow the clip on screen, in order. */
const following = computed(() =>
  moments
    .map((_, step) => onScreen.value + 1 + step)
    .filter(
      place => (props.again || place < limit.value) && !unreadable.has(place % moments.length),
    ),
)
/** The next clips wait behind the current one, so a change never shows a loading picture. */
const loaded = computed(() =>
  [
    onScreen.value,
    // During a cut, bring() changes onScreen before answer() clears asked.
    // Mounting the same key twice drops the surviving player's ref on cleanup.
    ...(asked.value === null || asked.value === onScreen.value ? [] : [asked.value]),
    ...following.value
      .filter(place => place !== asked.value)
      .slice(0, props.still || asked.value !== null ? 0 : AHEAD),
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
watch(
  onScreen,
  () => {
    told.value = false
    emit('moment', current.value)
  },
  { immediate: true },
)
const corner = inject(STAGE_CORNER, ref('left'))
/** An error is nobody's moment: the result alone says who got the point. */
// A side-out needs its full first pass. A scoring close-up can follow it, never replace it.
const sideOut = computed(() => props.scene.reel === 'sideout')
const wholePlay = (moment: StageMoment) => sideOut.value || moment.kind === 'long'
const isGlory = ({ kind }: StageMoment) => kind !== 'long' && isEarned(kind)
const isError = (moment: StageMoment) => moment.kind !== 'long' && !isGlory(moment)
const titlePlaces = computed(() => [corner.value === 'right' ? 'top-left' : 'top-right'] as const)
const title = computed(() =>
  props.scene.setNumber === null
    ? REEL_LABELS[props.scene.reel]
    : `第 ${props.scene.setNumber} 局${REEL_LABELS[props.scene.reel]}`,
)

function onState(at: number, state: ClipState) {
  states.set(at, state)
  if (state === 'failed') unreadable.add(at % moments.length)
  if (!props.playing) void startWithReadable()
  if (at === asked.value) {
    if (state === 'ready') void answer()
    else if (state === 'failed') {
      asked.value = null
      if (due) advance()
    }
    return
  }
  if (due && asked.value === null) advance()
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
const cover = inject(STAGE_COVER, null)
async function bring(at: number) {
  const moment = momentAt(at)
  const rally = props.match.rallies.find(item => item.id === moment?.rallyId)
  const swap = () => {
    onScreen.value = at
    void nextTick(() => curtains.get(at)?.set(1))
  }
  if (props.follower || !cover || !rally) return swap()
  const place = at % moments.length
  await cover(rally, swap, `${title.value} ${place + 1} / ${moments.length}`, place === 0)
}
async function answer() {
  const at = asked.value
  if (at === null) return
  due = stands = false
  clearTimeout(waiting)
  await bring(at)
  if (asked.value === at) asked.value = null
}
/** To a clip of the reel: always forwards, so a clip that was used is never needed again. */
function jump(moment: number) {
  let at = onScreen.value + 1
  while (at % moments.length !== moment) at += 1
  limit.value = Math.max(limit.value, (Math.floor(at / moments.length) + 1) * moments.length)
  asked.value = at
  if (states.get(at) === 'ready' && (!props.follower || clips.has(at))) void answer()
}
function followPart(part: number) {
  if (
    !props.follower ||
    !props.playing ||
    !Number.isInteger(part) ||
    part < 0 ||
    part >= moments.length
  )
    return
  if (part === onScreen.value % moments.length) {
    asked.value = null
    return
  }
  if (asked.value !== null && part === asked.value % moments.length) return
  jump(part)
}
type ClipView = InstanceType<typeof StageClipView>
const clips = new Map<number, ClipView>()
function keepClip(at: number, node: ClipView | null) {
  if (node) clips.set(at, node)
  else clips.delete(at)
}
function control(value: StageControl) {
  const count = moments.length
  if (!count) return
  const now = onScreen.value % count
  const clip = clips.get(onScreen.value)
  if (value.action === 'seek') {
    // A seek back into the current clip cancels the pending automatic cut.
    due = stands = false
    clearTimeout(waiting)
    emit('moment', current.value)
    clip?.seek((current.value?.from ?? 0) + value.at)
  } else if (value.action === 'restart' || (value.action === 'toggle' && stands)) jump(0)
  else if (value.action === 'toggle') clip?.toggle()
  else if (value.action === 'next') jump((now + 1) % count)
  else jump((now - 1 + count) % count)
}
function transport(): StageTransport {
  const times = clips.get(onScreen.value)?.times()
  return {
    kind: 'reel',
    rallyId: current.value?.rallyId ?? null,
    at: times?.at ?? 0,
    duration: times?.duration ?? 0,
    paused: times?.paused ?? false,
    ended: stands,
    part: moments.length ? onScreen.value % moments.length : 0,
    parts: moments.length,
  }
}
defineExpose({ control, transport, followPart })
function next(at: number) {
  if (at !== onScreen.value || due || !props.playing) return
  if (props.follower) {
    stands = true
    const clip = clips.get(at)
    if (clip && !clip.times().paused) clip.toggle()
    return
  }
  due = true
  waiting = setTimeout(giveUp, PATIENCE_MS)
  // What the director asked for comes first, but it may never load.
  if (asked.value === null) advance()
}
function giveUp() {
  asked.value = null
  advance()
  if (due) over()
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
  <div class="reel" :class="{ 'in-close-up': inCloseUp }">
    <StageCurtain
      v-for="item in loaded"
      :key="item.at"
      :ref="node => (node ? curtains.set(item.at, node as Curtain) : curtains.delete(item.at))"
      :hidden="item.at !== onScreen"
      :still="still"
    >
      <StageClip
        :ref="node => keepClip(item.at, node as ClipView | null)"
        :src="item.moment.src"
        :rate="rate"
        :from="item.moment.from"
        :to="item.moment.to"
        :hit="wholePlay(item.moment) ? undefined : item.moment.at"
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
                only: wholePlay(item.moment) || layers.reelHits === 'all' ? null : item.moment,
                quiet: layers.reelHits === 'none' || isError(item.moment),
                titled: scene.rosterEntryId !== null,
              }
        "
        @state="onState(item.at, $event)"
        @close-up="item.at === onScreen && (closeUpClip = $event ? item.at : null)"
        @progress="item.at === onScreen && emit('progress', $event)"
        @decided="item.at === onScreen && emit('decided')"
        @done="next(item.at)"
      />
    </StageCurtain>
    <!-- Keep our place while the camera moves, including during a cut to the next clip. -->
    <StagePlace :places="titlePlaces" :order="1" :smallest="0.7">
      <div class="reel__title" :class="{ left: corner === 'right' }">
        <strong>{{ title }}</strong
        ><span aria-hidden="true"
          ><i
            v-for="(moment, at) in moments"
            :key="moment.rallyId"
            :class="{ on: at <= onScreen % moments.length }"
        /></span>
        <Transition name="who" mode="out-in">
          <p
            v-if="current && !told && !sideOut && !scene.rosterEntryId && isGlory(current)"
            :key="onScreen"
            :class="current.side"
          >
            <b v-if="current.player">{{ current.player.jersey }}</b
            >{{ current.player?.name ?? match.teams[current.side === 'home' ? 0 : 1]?.name }}
          </p>
        </Transition>
      </div>
    </StagePlace>
  </div>
</template>

<style scoped>
.reel {
  position: absolute;
  inset: 0;
}
.reel__title {
  display: grid;
  justify-items: end;
  gap: 16px;
  text-shadow: 0 2px 6px #0b0d10aa;
  transition: opacity 280ms ease-in-out;
}
.in-close-up .reel__title {
  opacity: 0.8;
}
.reel__title.left {
  justify-items: start;
}
/* Whose moment it is, small, on the same edge as the title. */
.reel__title p {
  display: flex;
  align-items: center;
  margin: 0;
  padding-right: 14px;
  text-shadow: none;
  background: #0b0d10;
  font-size: 26px;
  font-weight: 640;
  line-height: 42px;
  white-space: nowrap;
}
.reel__title p {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  gap: 12px;
  padding-left: 14px;
  box-shadow: inset 6px 0 0 var(--kit);
}
.reel__title p.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.reel__title p b {
  margin-left: -14px;
  padding: 0 12px;
  background: var(--kit);
  color: var(--kit-ink);
  font-weight: 800;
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
.who-enter-active,
.who-leave-active {
  transition: opacity 0.2s linear;
}
.who-enter-active {
  /* A highlight that starts at once brings its own name. */
  transition-delay: 0.3s;
}
.who-enter-from,
.who-leave-to {
  opacity: 0;
}
</style>
