<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coachDomain'
import { sameScene, type StageCue, type StageScene } from '~/lib/stageLink'
import { playableRallies, stagePlayer, stageScore } from '~/utils/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  cue: StageCue
  /** The preview shows a scene without the transition. */
  still?: boolean
}>()
const emit = defineEmits<{ showing: [label: string] }>()

const WIDTH = 1920
const HEIGHT = 1080
const frame = useTemplateRef<HTMLElement>('frame')
const { width, height } = useElementSize(frame)
const scale = computed(() => Math.min(width.value / WIDTH, height.value / HEIGHT) || 0.0001)

const scene = shallowRef<StageScene>(props.cue.scene)
const wiping = ref(false)
const SWAP_MS = 430
const WIPE_MS = 1_000
let swapTimer: ReturnType<typeof setTimeout> | undefined
let wipeTimer: ReturnType<typeof setTimeout> | undefined

function show(next: StageScene) {
  if (sameScene(next, scene.value)) return
  clearTimeout(swapTimer)
  clearTimeout(wipeTimer)
  if (props.still) {
    scene.value = next
    return
  }
  wiping.value = false
  void nextTick(() => {
    wiping.value = true
    swapTimer = setTimeout(() => (scene.value = next), SWAP_MS)
    wipeTimer = setTimeout(() => (wiping.value = false), WIPE_MS)
  })
}
watch(
  () => props.cue,
  (cue, previous) => {
    // Changing an option must not bring back a replay that has already ended.
    if (cue.sceneId !== previous.sceneId) show(cue.scene)
  },
)
onUnmounted(() => {
  clearTimeout(swapTimer)
  clearTimeout(wipeTimer)
})

const live = ref(false)
/** The live picture stays connected behind the other scenes, so going back to it is instant. */
const holdLive = computed(
  () =>
    !props.still && props.match.captures.some(capture => capture.status.toLowerCase() === 'live'),
)
const reelPosition = ref(0)
const reelRally = shallowRef<CoachRally | null>(null)
const decided = ref(false)
watch(scene, () => (decided.value = false))
const shownRally = computed(() => {
  const current = scene.value
  if (current.kind === 'rally')
    return props.match.rallies.find(rally => rally.id === current.rallyId) ?? null
  return current.kind === 'live' ? reelRally.value : null
})
const score = computed(() =>
  stageScore(props.match, shownRally.value, scene.value.kind === 'rally' && decided.value),
)
const tag = computed(() =>
  scene.value.kind === 'live' && live.value
    ? '直播'
    : shownRally.value
      ? `回放 ${shownRally.value.display_ordinal}`
      : '',
)
const showScorebug = computed(
  () => props.cue.scorebug && ['live', 'rally'].includes(scene.value.kind) && score.value,
)
const player = computed(() =>
  scene.value.kind === 'player' && props.analytics
    ? stagePlayer(props.analytics, scene.value.rosterEntryId)
    : null,
)

const known = new Set(playableRallies(props.match).map(rally => rally.id))
watch(
  () => playableRallies(props.match),
  rallies => {
    const fresh = rallies.filter(
      rally => !known.has(rally.id) && rally.submission.analysis?.status === 'completed',
    )
    for (const rally of fresh) known.add(rally.id)
    const latest = fresh.at(-1)
    if (latest && !props.still && props.cue.autoReplay && scene.value.kind === 'live')
      show({ kind: 'rally', rallyId: latest.id })
  },
)

const label = computed(() => {
  if (scene.value.kind === 'player')
    return player.value ? `#${player.value.jersey} ${player.value.name}` : '球員'
  if (scene.value.kind === 'rally') return `第 ${shownRally.value?.display_ordinal ?? '—'} 回合回放`
  if (scene.value.kind === 'live' && holdLive.value && !live.value) return '正在連接直播'
  if (scene.value.kind === 'live')
    return live.value ? '直播' : `比賽回放 · 第 ${shownRally.value?.display_ordinal ?? '—'} 回合`
  return { card: '對戰卡', sets: '局數比分', teams: '兩隊比較' }[scene.value.kind]
})
watch(label, value => emit('showing', value), { immediate: true })
</script>

<template>
  <div ref="frame" class="stage-frame">
    <div class="stage" :style="{ transform: `translate(-50%, -50%) scale(${scale})` }">
      <StageLive
        v-if="scene.kind === 'live' || holdLive"
        v-show="scene.kind === 'live'"
        v-model:position="reelPosition"
        :match="match"
        @live="live = $event"
        @rally="reelRally = $event"
      />
      <StageRally
        v-if="scene.kind === 'rally'"
        :key="scene.rallyId"
        :match="match"
        :rally-id="scene.rallyId"
        @decided="decided = true"
        @ended="!still && show({ kind: 'live' })"
      />
      <StagePlayer
        v-else-if="scene.kind === 'player' && player"
        :key="player.id"
        :match="match"
        :player="player"
      />
      <StageBoard
        v-else-if="scene.kind === 'card' || scene.kind === 'sets' || scene.kind === 'teams'"
        :key="scene.kind"
        :match="match"
        :analytics="analytics"
        :kind="scene.kind"
      />
      <Transition name="bug">
        <StageScoreBug v-if="showScorebug && score" :score="score" :tag="tag" :live="live" />
      </Transition>
      <div v-if="wiping" class="stinger" aria-hidden="true"><i /><i /><i /></div>
    </div>
  </div>
</template>

<style scoped>
.stage-frame {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #000;
}
.stage {
  --home: #1f7bff;
  --away: #ff4a3d;
  position: absolute;
  top: 50%;
  left: 50%;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background: #070b12;
  color: #fff;
  font-family:
    'Barlow Condensed', 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
}
.stinger i {
  position: absolute;
  inset: -2px -30%;
  background: var(--home);
  clip-path: polygon(16% 0, 100% 0, 84% 100%, 0 100%);
  transform: translateX(-130%);
  animation: wipe 0.86s cubic-bezier(0.65, 0, 0.35, 1) forwards;
}
.stinger i:nth-child(2) {
  background: #ffd60a;
  animation-delay: 0.05s;
}
.stinger i:nth-child(3) {
  background: #0b111b;
  animation-delay: 0.1s;
}
.bug-enter-active,
.bug-leave-active {
  transition:
    transform 0.4s cubic-bezier(0.2, 0.9, 0.2, 1),
    opacity 0.3s;
}
.bug-enter-from,
.bug-leave-to {
  opacity: 0;
  transform: translateX(-120%);
}
@keyframes wipe {
  45%,
  52% {
    transform: none;
  }
  to {
    transform: translateX(130%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .stinger {
    display: none;
  }
}
</style>
