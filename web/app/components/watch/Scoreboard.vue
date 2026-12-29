<script setup lang="ts">
import type { StageScore, StageSetResult } from '~/utils/stage/stagePresentation'

/** The score like the board in a hall: a line per team, a column per set. A column opens its set. */
const props = defineProps<{
  score: StageScore
  sets: readonly StageSetResult[]
  /** The set that is played now; without it the match is over. */
  playing?: number | null
}>()
const selected = defineModel<number | null>({ default: null })
const SIDES = ['home', 'away'] as const
const won = (side: 'home' | 'away') => props.sets.filter(set => set.winner === side).length
const ahead = computed(() =>
  won('home') === won('away') ? null : won('home') > won('away') ? 'home' : 'away',
)
</script>

<template>
  <div class="board" :style="{ '--sets': Math.max(1, sets.length) }">
    <div v-for="side in SIDES" :key="side" class="board__team" :class="side">
      <span>{{ score[side].team.name }}</span
      ><b :class="{ behind: ahead && ahead !== side }">{{ won(side) }}</b>
    </div>
    <button
      v-for="(set, index) in sets"
      :key="set.number"
      type="button"
      class="board__set"
      :class="{ playing: playing === set.number }"
      :style="{ gridColumn: index + 3 }"
      :aria-pressed="selected === set.number"
      :aria-label="`第 ${set.number} 局，${set.home} 比 ${set.away}`"
      @click="selected = set.number"
    >
      <i :class="{ behind: set.home < set.away }">{{ set.home }}</i
      ><i :class="{ behind: set.away < set.home }">{{ set.away }}</i
      ><small>第 {{ set.number }} 局</small>
    </button>
  </div>
</template>

<style scoped>
.board {
  display: grid;
  grid-template-rows: 34px 34px 20px;
  grid-template-columns: minmax(0, 1fr) auto repeat(var(--sets), var(--set, 56px));
  align-items: center;
  font-family: var(--figures);
  font-variant-numeric: tabular-nums;
}
.board__team {
  --kit: var(--home);
  display: contents;
}
.board__team.away {
  --kit: var(--away);
}
.board__team span {
  grid-column: 1;
  overflow: hidden;
  padding-left: var(--s3);
  border-left: 3px solid var(--kit);
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  line-height: 26px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.board__team b {
  grid-column: 2;
  padding: 0 var(--s3);
  font-size: var(--text-2xl);
  font-weight: var(--weight-figure);
  line-height: 1;
}
.board__set {
  height: 100%;
  display: grid;
  grid-row: 1 / -1;
  grid-template-rows: subgrid;
  align-items: center;
  justify-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: var(--text);
  font: inherit;
  cursor: pointer;
  transition: background-color var(--t-fast) ease-out;
}
.board__set i {
  font-size: var(--text-lg);
  font-style: normal;
  font-weight: var(--weight-figure);
}
.board .behind {
  color: var(--text-2);
  font-weight: 500;
}
.board__set small {
  padding-bottom: 4px;
  color: var(--text-2);
  font-family: system-ui, sans-serif;
  font-size: var(--text-xs);
}
.board__set.playing small {
  color: var(--ball);
}
.board__set[aria-pressed='true'] {
  background: var(--surface-2);
}
.board__set[aria-pressed='true'] small {
  color: var(--text);
}
@media (hover: hover) {
  .board__set:hover:not([aria-pressed='true']) {
    background: #ffffff0d;
  }
}
.board__set:focus-visible {
  outline-offset: -2px;
}
@media (max-width: 760px) {
  .board {
    grid-template-rows: 27px 27px;
  }
  .board__set small {
    display: none;
  }
}
@media (max-width: 1100px) {
  .board {
    --set: 46px;
  }
}
</style>
