<script setup lang="ts">
import { POINT_RESULT_MS } from '~/utils/replay/pointPlay'
import type { StageScore } from '~/utils/stage/stagePresentation'

/** The score in the corner of a picture. The points stand on white: they are what people look for. */
const props = defineProps<{
  score: StageScore
  shown: boolean
  announceOnName?: boolean
  /** Whose serve it is, when it was seen, and how many serves were struck so far. */
  serving?: 'home' | 'away' | null
  served?: number
  /** What the score belongs to. Only a point won while this stays the same is told. */
  about: string | null
  /** Where it stands; the footage may have its own on one side. */
  corner?: 'left' | 'right'
  /** Set and rally, and what kind of picture it is. */
  note?: { place: string; kind: string; live: boolean; more: string | null } | null
}>()
const SIDES = ['home', 'away'] as const
const root = useTemplateRef<HTMLElement>('root')
const scored = ref<'home' | 'away' | null>(null)
defineExpose({ scored })
useStageGate().busy(() => scored.value !== null)
/** The ball changes rows once the call of the point has left them. */
const holds = ref(props.serving ?? null)
watch([() => props.serving, scored] as const, ([side, told]) => {
  if (!told || props.announceOnName) holds.value = side ?? null
})
const { block } = useStageLayout()
useStageSize(root, () => {
  const box = root.value
  if (!box) return
  block('score', {
    x: box.offsetLeft,
    y: box.offsetTop,
    width: box.offsetWidth,
    height: box.offsetHeight,
  })
})
watch(
  () => [props.shown, props.corner] as const,
  async ([shown]) => {
    if (!shown) return block('score', null)
    await nextTick()
    const box = root.value
    if (!box) return
    block('score', {
      x: box.offsetLeft,
      y: box.offsetTop,
      width: box.offsetWidth,
      height: box.offsetHeight,
    })
  },
  { flush: 'post' },
)
// A new rally or a scoreboard toggle must never announce the new starting score.
watch(
  [
    () => props.score.setNumber,
    () => props.score.home.points,
    () => props.score.away.points,
    () => props.about,
    () => props.shown,
  ] as const,
  ([set, home, away, about, shown], [oldSet, oldHome, oldAway, oldAbout, wasShown], onCleanup) => {
    scored.value = null
    if (!shown || !wasShown || set !== oldSet || about !== oldAbout) return
    if (home === oldHome + 1 && away === oldAway) scored.value = 'home'
    else if (away === oldAway + 1 && home === oldHome) scored.value = 'away'
    else return
    const timer = setTimeout(() => (scored.value = null), POINT_RESULT_MS)
    onCleanup(() => clearTimeout(timer))
  },
)
</script>

<template>
  <Transition name="bug">
    <div v-if="shown" ref="root" class="bug" :class="corner">
      <div class="bug__score">
        <template v-for="side in SIDES" :key="side">
          <i :class="side" />
          <span class="bug__name"
            ><StageFit
              :text="score[side].team.name"
              :size="32"
              :width="250"
              :weight="700"
              :widest="104"
          /></span>
          <span class="bug__serve" />
          <span class="bug__sets">{{ score[side].sets }}</span>
          <span class="bug__points" :class="[side, { scored: scored === side }]"
            ><b :key="score[side].points">{{ score[side].points }}</b></span
          >
        </template>
        <div v-if="holds" class="bug__ball">
          <StageServe :side="holds" :served="served ?? 0" />
        </div>
        <div
          v-if="scored && !announceOnName"
          :key="scored + score[scored].points"
          class="bug__winner"
          :class="scored"
          :style="{ animationDuration: POINT_RESULT_MS + 'ms' }"
          role="status"
        >
          <StageFit
            :text="score[scored].team.name"
            :size="32"
            :width="250"
            :weight="700"
            :widest="104"
          />
          <b>得分</b>
        </div>
      </div>
      <p v-if="note">
        <b :class="{ live: note.live }">{{ note.kind }}</b
        >{{ note.place }}<small v-if="note.more">{{ note.more }}</small>
      </p>
    </div>
  </Transition>
</template>

<style scoped>
.bug {
  position: absolute;
  top: 44px;
  left: 48px;
  display: grid;
  justify-items: start;
}
.bug.right {
  right: 48px;
  left: auto;
  justify-items: end;
}
.bug__score {
  position: relative;
  display: grid;
  grid-template-columns: 14px auto 28px auto 78px;
  grid-auto-rows: 54px;
  row-gap: 2px;
  background: #0b0d10;
  color: #fff;
}
.bug__score > i {
  background: var(--home);
}
.bug__score > i.away {
  background: var(--away);
}
.bug__name {
  min-width: 150px;
  display: flex;
  align-items: center;
  padding: 0 16px 0 18px;
}
.bug__ball {
  position: absolute;
  grid-column: 3 / 4;
  grid-row: 1 / 3;
  inset: 0;
}
.bug__sets {
  display: grid;
  place-items: center;
  padding: 0 20px 0 18px;
  color: #c3cad3;
  font-size: 32px;
  font-weight: 600;
}
.bug__points {
  position: relative;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: #fff;
  color: #0b0d10;
  font-size: 42px;
  font-stretch: 94%;
}
.bug__points b {
  grid-area: 1 / 1;
  font-weight: 780;
  line-height: 1;
}

/* The white point cell extends back across the winning row. Its footprint never changes. */
.bug__winner {
  position: absolute;
  grid-column: 2 / 5;
  grid-row: 1 / 2;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 3px 0 18px;
  background: white;
  color: #0b0d10;
  animation: extend ease-in-out both;
}
.bug__winner.away {
  grid-row: 2 / 3;
}
.bug__winner b {
  white-space: nowrap;
  font-size: 25px;
  font-weight: 800;
}
.bug__points.scored b {
  animation: count var(--board-in) both;
}
@keyframes extend {
  from,
  to {
    clip-path: inset(0 0 0 100%);
  }
  16%,
  83% {
    clip-path: inset(0);
  }
}
@keyframes count {
  from {
    transform: translateY(100%);
  }
  64% {
    transform: translateY(-5%);
  }
  to {
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .bug__winner,
  .bug__points.scored b {
    animation: none;
  }
}
.bug p {
  display: flex;
  align-items: center;
  margin: 0;
  background: #0b0d10d9;
  color: #e6eaef;
  font-size: 23px;
  font-weight: 560;
  line-height: 40px;
}
.bug p b {
  margin-right: 14px;
  padding: 0 14px;
  background: #ffffff2e;
  font-weight: 680;
}
.bug p b.live {
  background: var(--onair);
  color: #fff;
}
.bug p::after {
  width: 16px;
  content: '';
}
.bug small {
  margin-left: 14px;
  color: #aeb7c2;
  font-size: 20px;
}
.bug-enter-active {
  transition: clip-path var(--plate) var(--board-delay);
}
.bug-leave-active {
  transition: opacity var(--plate-out);
}
.bug-enter-from {
  clip-path: inset(0 100% 0 0);
}
.bug-enter-to {
  clip-path: inset(0);
}
.bug-leave-to {
  opacity: 0;
}
</style>
