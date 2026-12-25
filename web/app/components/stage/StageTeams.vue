<script setup lang="ts">
import type { StageScore } from '~/utils/stagePresentation'

/**
 * The two teams, in one of a few fixed places. One set of plates goes and the next one comes: a
 * name never flies across the screen, and every set keeps its own figures until it is gone.
 */
export type TeamsPose = 'corner' | 'card' | 'board' | 'home' | 'away' | 'hidden'

const props = defineProps<{
  score: StageScore
  pose: TeamsPose
  /** The big figure on a board: sets won, or the points of one set. */
  figure: 'sets' | 'points'
  /** Where the small score stands; the footage may have its own on one side. */
  corner?: 'left' | 'right'
}>()

const SIDES = ['home', 'away'] as const
const WEIGHT = 720
/** The side that has just scored; its edge lights up for a moment. */
const scored = ref<'home' | 'away' | null>(null)
let light: ReturnType<typeof setTimeout> | undefined
watch(
  // Three sources: one array would count every refresh of the match as a change.
  [
    () => props.score.setNumber,
    () => props.score.home.points,
    () => props.score.away.points,
  ] as const,
  ([set, home, away], [oldSet, oldHome, oldAway]) => {
    clearTimeout(light)
    const side =
      set !== oldSet || props.pose !== 'corner'
        ? null
        : home === oldHome + 1 && away === oldAway
          ? 'home'
          : away === oldAway + 1 && home === oldHome
            ? 'away'
            : null
    scored.value = side
    if (side) light = setTimeout(() => (scored.value = null), 3_400)
  },
)
onBeforeUnmount(() => clearTimeout(light))
</script>

<template>
  <Transition name="plates">
    <div v-if="pose === 'corner'" key="corner" class="teams corner" :class="corner">
      <div
        v-for="side in SIDES"
        :key="side"
        class="plate"
        :class="[side, { scored: scored === side }]"
      >
        <i class="kit" />
        <StageFit
          :text="score[side].team.name"
          :size="31"
          :width="232"
          :weight="WEIGHT"
          :widest="106"
        />
        <span class="sets"
          ><i v-for="n in 3" :key="n" :class="{ won: n <= score[side].sets }"
        /></span>
        <span class="figure"
          ><Transition name="count"
            ><b :key="score[side].points">{{ score[side].points }}</b></Transition
          ></span
        >
      </div>
    </div>
    <div v-else-if="pose === 'card'" key="card" class="teams card">
      <div v-for="side in SIDES" :key="side" class="plate" :class="side">
        <StageFit
          :text="score[side].team.name"
          :size="124"
          :width="722"
          :weight="WEIGHT"
          :widest="106"
        />
        <i class="kit" />
      </div>
    </div>
    <div v-else-if="pose === 'board'" key="board" class="teams board">
      <div v-for="side in SIDES" :key="side" class="plate" :class="side">
        <StageFit
          :text="score[side].team.name"
          :size="58"
          :width="502"
          :weight="WEIGHT"
          :widest="106"
        />
        <span class="figure"
          ><Transition name="swap"
            ><b :key="`${figure}-${score[side][figure]}`">{{ score[side][figure] }}</b></Transition
          ></span
        >
        <i class="kit" />
      </div>
    </div>
    <div v-else-if="pose !== 'hidden'" :key="pose" class="teams player">
      <div class="plate" :class="pose">
        <StageFit
          :text="score[pose].team.name"
          :size="32"
          :width="470"
          :weight="WEIGHT"
          :widest="106"
        />
        <i class="kit" />
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.plate {
  --kit: var(--home);
  position: absolute;
  display: flex;
  align-items: center;
  color: var(--chalk);
}
.plate.away {
  --kit: var(--away);
}
.kit {
  position: absolute;
  background: var(--kit);
}
.figure {
  position: relative;
  display: grid;
  place-items: center;
  overflow: hidden;
  height: 100%;
  flex: none;
  font-stretch: 92%;
}
.figure b {
  grid-area: 1 / 1;
  font-weight: 760;
  line-height: 1;
}

.corner .plate {
  top: 44px;
  left: 48px;
  width: 404px;
  height: 54px;
  box-sizing: border-box;
  overflow: hidden;
  padding-left: 24px;
  border-radius: 3px;
  background: #15181d;
}
.corner.right .plate {
  right: 48px;
  left: auto;
}
.corner .plate.away {
  top: 99px;
}
.corner .kit {
  top: 0;
  left: 0;
  width: 5px;
  height: 100%;
  transform-origin: 0 50%;
}
.corner .fit {
  width: 232px;
  flex: none;
}
.corner .figure {
  width: 80px;
  margin-left: auto;
  font-size: 39px;
}
.sets {
  width: 49px;
  display: flex;
  gap: 5px;
  margin-left: 12px;
}
.sets i {
  width: 13px;
  height: 4px;
  background: #ffffff38;
}
.sets i.won {
  background: var(--chalk);
}
.corner .scored .kit {
  animation: scored 3.4s linear;
}
.corner .scored {
  background: color-mix(in srgb, var(--kit, #fff) 42%, #15181d);
}
@keyframes scored {
  0%,
  100% {
    transform: none;
  }
  5%,
  90% {
    transform: scaleX(2.6);
  }
}

.card .plate {
  top: 250px;
  left: 140px;
  width: 770px;
  height: 164px;
  box-sizing: border-box;
  justify-content: flex-end;
  padding: 0 24px;
}
.card .plate.away {
  left: 1010px;
  justify-content: flex-start;
}
.card .kit,
.board .kit,
.player .kit {
  right: 0;
  bottom: 0;
  left: 0;
  height: 4px;
}

.board .plate {
  top: 74px;
  left: 140px;
  width: 700px;
  height: 104px;
  box-sizing: border-box;
  justify-content: space-between;
  padding-left: 24px;
}
.board .plate.away {
  left: 1080px;
  flex-direction: row-reverse;
  padding: 0 24px 0 0;
}
.board .figure {
  width: 150px;
  font-size: 89px;
}

.player .plate {
  top: 92px;
  left: 110px;
  width: 470px;
  height: 52px;
}

/* The new set comes up in its place, the old one is gone before it can be read twice. */
.teams {
  position: absolute;
  inset: 0;
}
.plates-enter-active {
  transition: opacity var(--plate);
}
.plates-enter-active .plate {
  transition: transform var(--plate);
}
.plates-leave-active {
  transition: opacity var(--plate-out);
}
.plates-enter-from,
.plates-leave-to {
  opacity: 0;
}
.plates-enter-from .plate {
  transform: translateY(18px);
}
.corner.plates-enter-from .plate {
  transform: translateX(-24px);
}
.corner.right.plates-enter-from .plate {
  transform: translateX(24px);
}
.count-enter-active,
.count-leave-active {
  transition:
    transform var(--board-in),
    opacity var(--layer);
}
.count-enter-from {
  opacity: 0;
  transform: translateY(90%);
}
.count-leave-to {
  opacity: 0;
  transform: translateY(-90%);
}
.swap-enter-active {
  transition: opacity var(--board-in);
}
.swap-leave-active {
  transition: opacity var(--plate-out);
}
.swap-enter-from,
.swap-leave-to {
  opacity: 0;
}
</style>
