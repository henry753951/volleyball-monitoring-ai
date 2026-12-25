<script setup lang="ts">
import type { StageScore, StageSetResult } from '~/utils/stagePresentation'

/**
 * The score across the top of the coach pages: home left, away right, the sets in between. While a
 * match is played the large figures are the points of the set, otherwise the sets won.
 */
const props = defineProps<{
  score: StageScore
  sets: readonly StageSetResult[]
  note?: string
  /** How old the live picture is, in seconds. */
  delayS?: number | null
  /** How far the score has been worked out. */
  progress?: string | null
  /** The live picture is on. */
  live?: boolean
  /** The match is being played now. */
  inPlay?: boolean
}>()
const SIDES = ['home', 'away'] as const
const result = computed(() => !props.inPlay && props.sets.some(set => set.winner))
const figure = (side: 'home' | 'away') =>
  result.value ? props.sets.filter(set => set.winner === side).length : props.score[side].points
</script>

<template>
  <div class="surface-dark strip">
    <div v-for="side in SIDES" :key="side" class="strip__team" :class="side">
      <span>{{ score[side].team.name }}</span>
      <!-- A new point pushes the old one out. -->
      <b
        ><Transition name="point"
          ><i :key="figure(side)">{{ figure(side) }}</i></Transition
        ></b
      >
    </div>
    <ol>
      <li
        v-for="set in sets"
        :key="set.number"
        :class="{ current: inPlay && set.number === score.setNumber }"
      >
        <small>第 {{ set.number }} 局</small
        ><span
          ><i :class="{ won: set.winner === 'home' }">{{ set.home }}</i
          >:<i :class="{ won: set.winner === 'away' }">{{ set.away }}</i></span
        >
      </li>
      <li v-if="note" class="note">
        <UiChip :tone="live ? 'live' : 'neutral'" :label="note" /><small v-if="delayS"
          >延遲 {{ delayS.toFixed(1) }} 秒</small
        >
      </li>
      <li v-if="progress" class="progress">{{ progress }}</li>
    </ol>
  </div>
</template>

<style scoped>
.strip {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  background: var(--surface);
}
.strip__team {
  --kit: var(--home);
  min-width: 0;
  height: 84px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  padding: 0 var(--s5);
  border-bottom: 3px solid var(--kit);
}
.strip__team.away {
  --kit: var(--away);
  order: 3;
  flex-direction: row-reverse;
}
.strip__team span {
  min-width: 0;
  overflow: hidden;
  font-family: var(--figures);
  font-size: var(--text-2xl);
  font-weight: var(--weight-strong);
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.strip__team b {
  position: relative;
  overflow: hidden;
  font-family: var(--figures);
  font-size: var(--text-score);
  font-stretch: 94%;
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.1;
}
.strip__team b i {
  display: block;
}
.point-enter-active,
.point-leave-active {
  transition:
    transform var(--t-slow) var(--ease-move),
    opacity var(--t-slow) var(--ease-move);
}
.point-leave-active {
  position: absolute;
  inset: 0;
}
.point-enter-from {
  opacity: 0;
  transform: translateY(100%);
}
.point-leave-to {
  opacity: 0;
  transform: translateY(-100%);
}
.strip ol {
  order: 2;
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0 var(--s4);
  border-bottom: 3px solid var(--line);
  list-style: none;
}
.strip li {
  display: grid;
  justify-items: center;
  gap: 7px;
  padding: 0 var(--s4);
  color: var(--text-2);
}
.strip li + li {
  border-left: 1px solid var(--line);
}
.strip li.current {
  color: var(--text);
}
.strip li small {
  font-size: var(--text-xs);
}
.strip li > span:not(.ui-chip) {
  display: flex;
  gap: var(--s1);
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.strip i {
  font-style: normal;
}
.strip i.won {
  color: var(--text);
  font-weight: var(--weight-figure);
}
@media (prefers-reduced-motion: reduce) {
  .point-enter-active,
  .point-leave-active {
    transition: none;
  }
  .point-leave-active {
    display: none;
  }
}
@media (max-width: 760px) {
  .strip {
    grid-template-columns: 1fr 1fr;
  }
  .strip__team {
    height: 60px;
    padding: 0 14px;
  }
  .strip__team span {
    font-size: var(--text-lg);
  }
  .strip__team b {
    font-size: var(--text-3xl);
  }
  .strip ol {
    order: 4;
    grid-column: 1 / -1;
    height: 52px;
    justify-content: center;
    border: 0;
  }
}
</style>
