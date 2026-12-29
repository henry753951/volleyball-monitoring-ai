<script setup lang="ts">
import type { Side } from '~/utils/stage/stageHighlights'

/**
 * Between two pictures: the colours of both teams close from the two sides, each with its own name
 * and score, and open again on the next picture. That one is put in place while nobody can see it,
 * and the doors stay shut until it can play: a slow line makes the moment longer, never jerky.
 */
export interface StingerFace {
  label: string
  /** Highlights open with a title instead of the two teams. */
  title?: { side: Side | null; jersey: string | null; name: string; sub: string }
  left: { side: Side; name: string; points: number | null }
  right: { side: Side; name: string; points: number | null }
}
const props = defineProps<{ still?: boolean }>()
const emit = defineEmits<{ covered: [value: boolean]; opens: [] }>()
const root = useTemplateRef<HTMLDivElement>('root')
const IN_MS = 420
const READ_MS = 520
const TITLE_MS = 1_500
const OUT_MS = 860
const LONGEST_WAIT_MS = 8_000
const CHECK_MS = 80
const face = shallowRef<StingerFace | null>(null)
const phase = ref<'off' | 'in' | 'out'>('off')
interface Change {
  face: StingerFace
  swap: () => void
  ready: () => boolean
}
let next: Change | null = null
let running: Promise<void> | null = null
let gone = false
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// Wait for the rendered door, including a late first paint on a busy GPU.
async function doors(ms: number) {
  await nextTick()
  const door = root.value?.querySelector('.left')
  const animation = door?.getAnimations?.()[0]
  if (!animation) return wait(ms)
  await Promise.race([animation.finished.catch(() => undefined), wait(ms + 300)])
}
async function run() {
  while (next && !gone) {
    face.value = next.face
    phase.value = 'in'
    await doors(IN_MS)
    if (gone) break
    emit('covered', true)
    // Whatever was asked for last wins; the doors never open on something that is over.
    while (next && !gone) {
      const now: Change = next
      next = null
      face.value = now.face
      now.swap()
      await nextTick()
      const since = Date.now()
      await wait(now.face.title ? TITLE_MS : READ_MS)
      while (!now.ready() && !next && !gone && Date.now() - since < LONGEST_WAIT_MS)
        await wait(CHECK_MS)
    }
    phase.value = 'out'
    if (!gone) emit('opens')
    await doors(OUT_MS)
    phase.value = 'off'
    await nextTick()
    if (!gone && !next) emit('covered', false)
  }
  running = null
}
/** Resolves when the new picture can be seen as a whole. */
function cover(nextFace: StingerFace, swap: () => void, ready: () => boolean = () => true) {
  if (props.still || !import.meta.client || document.hidden) {
    swap()
    return Promise.resolve()
  }
  next = { face: nextFace, swap, ready }
  running ??= run()
  return running
}
onBeforeUnmount(() => (gone = true))
defineExpose({ cover })
</script>

<template>
  <div ref="root" v-if="face && phase !== 'off'" class="stinger" :class="phase" aria-hidden="true">
    <div
      v-for="end in ['left', 'right'] as const"
      :key="end"
      class="stinger__door"
      :class="[end, face.title?.side ?? face[end].side]"
    >
      <Transition name="turn" mode="out-in">
        <div v-if="!face.title" :key="face[end].name + face[end].points" class="stinger__team">
          <StageFit :text="face[end].name" :size="104" :width="560" :weight="780" :widest="104" />
          <b v-if="face[end].points !== null">{{ face[end].points }}</b>
        </div>
      </Transition>
    </div>
    <Transition name="turn" mode="out-in">
      <div v-if="face.title" key="title" class="stinger__title" :class="face.title.side ?? 'both'">
        <b v-if="face.title.jersey">{{ face.title.jersey }}</b>
        <div>
          <StageFit :text="face.title.name" :size="150" :width="1080" :weight="840" />
          <span>{{ face.title.sub }}</span>
        </div>
      </div>
      <p v-else :key="face.label">{{ face.label }}</p>
    </Transition>
  </div>
</template>

<style scoped>
.stinger {
  position: absolute;
  z-index: 2000000;
  inset: 0;
  overflow: hidden;
}
.stinger__door {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1040px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: center;
  background: var(--kit);
  color: var(--kit-ink);
  transition: background-color 0.3s;
  will-change: transform;
}
.stinger__team {
  display: grid;
  gap: 20px;
}
.left .stinger__team {
  justify-items: end;
}
.stinger__title {
  --kit: #0b0d10;
  --kit-ink: #fff;
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 64px;
  color: var(--kit-ink);
  transform: translate(-50%, -50%);
}
.stinger__title.home {
  --kit-ink: var(--home-ink, #fff);
}
.stinger__title.away {
  --kit-ink: var(--away-ink, #fff);
}
.stinger__title.both {
  padding: 56px 90px;
  background: var(--kit);
}
.stinger__title b {
  font-size: 380px;
  font-stretch: 90%;
  font-weight: 860;
  line-height: 0.8;
}
.stinger__title div {
  display: grid;
  gap: 30px;
}
.stinger__title span {
  font-size: 58px;
  font-weight: 640;
  line-height: 1;
  white-space: nowrap;
}
.stinger__title.both div {
  justify-items: center;
}
.stinger__door.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
/* The seam leans, so the two halves lock into each other. */
.stinger__door.left {
  left: 0;
  align-items: flex-end;
  padding-right: 250px;
  clip-path: polygon(0 0, 100% 0, 84.6% 100%, 0 100%);
}
.stinger__door.right {
  right: 0;
  align-items: flex-start;
  padding-left: 250px;
  clip-path: polygon(15.4% 0, 100% 0, 100% 100%, 0 100%);
}
.stinger__door b {
  font-size: 330px;
  font-stretch: 94%;
  font-weight: 840;
  line-height: 0.86;
}
.stinger p {
  position: absolute;
  top: 79%;
  left: 50%;
  margin: 0;
  padding: 14px 40px;
  background: #0b0d10;
  color: #fff;
  font-size: 50px;
  font-weight: 740;
  line-height: 1.25;
  white-space: nowrap;
  transform: translate(-50%, -50%);
}
.in .left {
  animation: shut-left 0.42s cubic-bezier(0.3, 0, 0.1, 1) both;
}
.in .right {
  animation: shut-right 0.42s cubic-bezier(0.3, 0, 0.1, 1) both;
}
.in p {
  animation: word 0.32s 0.26s cubic-bezier(0.16, 1.4, 0.4, 1) both;
}
.in .stinger__team > *,
.in .stinger__title > * {
  animation: rise 0.4s 0.16s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.out .left {
  animation: open-left 0.72s 0.14s cubic-bezier(0.72, 0, 0.2, 1) both;
}
.out .right {
  animation: open-right 0.72s 0.14s cubic-bezier(0.72, 0, 0.2, 1) both;
}
.out p,
.out .stinger__title {
  animation: gone 0.26s cubic-bezier(0.5, 0, 0.9, 0.5) both;
}
/* What is written on a door is gone before the picture shows between them. */
.out .stinger__team {
  animation: fade-away 0.26s linear both;
}
/* While the doors are shut one text gives way to the next. */
.turn-leave-active {
  transition: opacity 0.16s linear;
}
.turn-leave-to {
  opacity: 0;
}
@keyframes shut-left {
  from {
    transform: translateX(-101%);
  }
}
@keyframes shut-right {
  from {
    transform: translateX(101%);
  }
}
@keyframes open-left {
  to {
    transform: translateX(-101%);
  }
}
@keyframes open-right {
  to {
    transform: translateX(101%);
  }
}
@keyframes word {
  from {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.6);
  }
}
@keyframes fade-away {
  to {
    opacity: 0;
  }
}
@keyframes gone {
  to {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.86);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(60px);
  }
}
</style>
