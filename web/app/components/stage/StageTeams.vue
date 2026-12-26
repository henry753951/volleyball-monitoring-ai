<script setup lang="ts">
import { prefersStill, STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'
import type { StageScore } from '~/utils/stagePresentation'

/** The score in the corner of a picture. The points stand on white: they are what people look for. */
const props = defineProps<{
  score: StageScore
  shown: boolean
  /** What the score belongs to. Only a point won while this stays the same is told. */
  about: string | null
  /** The picture says already who scored; here only the number changes and lights up. */
  plain?: boolean
  /** Where it stands; the footage may have its own on one side. */
  corner?: 'left' | 'right'
  /** Set and rally, and what kind of picture it is. */
  note?: { place: string; kind: string; live: boolean; more: string | null } | null
}>()
const SIDES = ['home', 'away'] as const
const root = useTemplateRef<HTMLElement>('root')
/** The points as they stand in the corner. A new one gets there only with its number. */
const points = reactive({ home: props.score.home.points, away: props.score.away.points })
/**
 * The side that has just scored; its points light up for a moment. A point is told once: by the line
 * at the foot, or, where the picture says it already, by the word beside the score.
 */
const scored = ref<'home' | 'away' | null>(null)
/** The new number of one team, on its way from the foot of the picture to its own line. */
const flying = shallowRef<{ side: 'home' | 'away'; points: number } | null>(null)
useStageGate().busy(() => flying.value !== null || scored.value !== null)
const TOLD_MS = 1_050
const FLY_MS = 560
const LIT_MS = 1_600
const FOOT = { x: STAGE_WIDTH / 2, y: STAGE_HEIGHT - 110, scale: 1.7 }
const { block } = useStageLayout()
/** Room for the word that comes out beside the points. */
const FLAG = 130
useStageSize(root, () => {
  const box = root.value
  if (!box) return
  block('score', {
    x: box.offsetLeft - (props.corner === 'right' ? FLAG : 0),
    y: box.offsetTop,
    width: box.offsetWidth + FLAG,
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
      x: box.offsetLeft - (props.corner === 'right' ? FLAG : 0),
      y: box.offsetTop,
      width: box.offsetWidth + FLAG,
      height: box.offsetHeight,
    })
  },
  { flush: 'post' },
)
let timers: ReturnType<typeof setTimeout>[] = []
const later = (ms: number, act: () => void) => timers.push(setTimeout(act, ms))
function settle() {
  timers.forEach(clearTimeout)
  timers = []
  flying.value = scored.value = null
  points.home = props.score.home.points
  points.away = props.score.away.points
}
/** Only the team that scored has a number here, so nobody has to ask whose it is. */
async function tell(side: 'home' | 'away') {
  settle()
  if (props.plain) {
    scored.value = side
    later(LIT_MS, () => (scored.value = null))
    return
  }
  const now = props.score[side].points
  points[side] = now - 1
  flying.value = { side, points: now }
  await nextTick()
  const cell = root.value?.querySelector<HTMLElement>(`.bug__points.${side}`)
  const plate = root.value?.querySelector<HTMLElement>('.fly__points')
  const land = () => {
    flying.value = null
    points[side] = now
    scored.value = side
    later(LIT_MS, () => (scored.value = null))
  }
  if (!cell || !plate || !root.value) return land()
  // It lies in its place in the corner already and is only moved to the foot; both are measured
  // inside the stage, so the size of the window does not matter.
  const [left, top] = [
    root.value.offsetLeft + cell.offsetLeft,
    root.value.offsetTop + cell.offsetTop,
  ]
  plate.style.left = `${cell.offsetLeft}px`
  plate.style.top = `${cell.offsetTop}px`
  // The name and the number stand in the middle as one.
  const who = root.value.querySelector<HTMLElement>('.fly__who')
  const width = cell.offsetWidth * FOOT.scale
  const x = FOOT.x + (who?.offsetWidth ?? 0) / 2
  if (who) who.style.right = `${STAGE_WIDTH - x + width / 2}px`
  const from = `translate(${x - left - cell.offsetWidth / 2}px, ${
    FOOT.y - top - cell.offsetHeight / 2
  }px) scale(${FOOT.scale})`
  plate.style.transform = from
  later(TOLD_MS, () => {
    plate.animate([{ transform: from }, { transform: 'none' }], {
      duration: FLY_MS,
      easing: 'cubic-bezier(0.6, 0, 0.15, 1)',
      fill: 'forwards',
    })
  })
  later(TOLD_MS + FLY_MS, land)
}
watch(
  // Three sources: one array would count every refresh of the match as a change.
  [
    () => props.score.setNumber,
    () => props.score.home.points,
    () => props.score.away.points,
    () => props.about,
  ] as const,
  ([set, home, away, about], [oldSet, oldHome, oldAway, oldAbout]) => {
    const side =
      set !== oldSet || about !== oldAbout || !props.shown
        ? null
        : home === oldHome + 1 && away === oldAway
          ? 'home'
          : away === oldAway + 1 && home === oldHome
            ? 'away'
            : null
    if (side && !prefersStill()) void tell(side)
    else settle()
  },
)
onBeforeUnmount(settle)
</script>

<template>
  <Transition name="bug">
    <div v-if="shown" ref="root" class="bug" :class="corner">
      <div v-if="flying" class="fly" :class="flying.side">
        <p class="fly__who">
          <b>{{ score[flying.side].team.name }}</b
          ><span>得分</span>
        </p>
        <b class="fly__points">{{ flying.points }}</b>
      </div>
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
          <span class="bug__sets">{{ score[side].sets }}</span>
          <span class="bug__points" :class="[side, { scored: scored === side }]"
            ><b>{{ points[side] }}</b></span
          >
        </template>
      </div>
      <Transition name="flag"
        ><b v-if="scored && plain" class="bug__flag" :class="scored">得分</b></Transition
      >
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
  display: grid;
  grid-template-columns: 14px auto auto 78px;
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
  padding: 0 22px 0 18px;
}
.bug__sets {
  display: grid;
  place-items: center;
  padding: 0 20px 0 4px;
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
  transition:
    background-color 0.25s linear,
    color 0.25s linear;
}
.bug__points b {
  grid-area: 1 / 1;
  font-weight: 780;
  line-height: 1;
}
.bug__points.scored {
  background: var(--home);
  color: var(--home-ink, #fff);
}
.bug__points.away.scored {
  background: var(--away);
  color: var(--away-ink, #fff);
}
.fly {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.fly.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
/* The name ends where the number begins, so the two are read as one. */
.bug .fly__who {
  position: fixed;
  top: 924px;
  height: 92px;
  background: none;
  font-size: 44px;
  line-height: 92px;
  white-space: nowrap;
  animation:
    who 0.36s cubic-bezier(0.16, 1, 0.3, 1) both,
    who-gone 0.2s 1.02s linear forwards;
}
.bug .fly__who::after {
  display: none;
}
.bug .fly__who b {
  margin: 0;
  padding: 0 28px;
  background: var(--kit);
  color: var(--kit-ink);
  font-weight: 780;
}
.fly__who span {
  padding: 0 24px;
  background: #0b0d10;
  color: #fff;
  font-size: 34px;
  font-weight: 700;
}
.fly__points {
  position: absolute;
  z-index: 3;
  width: 78px;
  height: 54px;
  display: grid;
  place-items: center;
  background: var(--kit);
  color: var(--kit-ink);
  font-size: 42px;
  font-stretch: 94%;
  font-weight: 800;
  animation: number 0.3s 0.08s both;
}
@keyframes who {
  from {
    clip-path: inset(0 0 0 100%);
  }
  to {
    clip-path: inset(0);
  }
}
@keyframes who-gone {
  to {
    opacity: 0;
  }
}
@keyframes number {
  from {
    opacity: 0;
  }
}
/* Out of the line of the team that scored. */
.bug__flag {
  position: absolute;
  z-index: -1;
  top: 0;
  left: 100%;
  height: 54px;
  padding: 0 26px;
  background: var(--home);
  color: var(--home-ink, #fff);
  font-size: 34px;
  font-weight: 760;
  line-height: 54px;
  white-space: nowrap;
}
.bug__flag.away {
  top: 56px;
  background: var(--away);
  color: var(--away-ink, #fff);
}
.right .bug__flag {
  right: 100%;
  left: auto;
}
.flag-enter-active {
  transition: transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
}
.flag-leave-active {
  transition: transform 0.25s ease-in;
}
.flag-enter-from,
.flag-leave-to {
  transform: translateX(-100%);
}
.right .flag-enter-from,
.right .flag-leave-to {
  transform: translateX(100%);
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
