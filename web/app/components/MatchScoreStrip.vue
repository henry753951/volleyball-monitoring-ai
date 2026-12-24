<script setup lang="ts">
import type { StageScore, StageSetResult } from '~/utils/stagePresentation'

/** The score across the top of the coach pages: home left, away right, the sets in between. */
defineProps<{ score: StageScore; sets: readonly StageSetResult[]; note?: string; live?: boolean }>()
const SIDES = ['home', 'away'] as const
</script>

<template>
  <div class="strip">
    <div v-for="side in SIDES" :key="side" class="strip__team" :class="side">
      <span>{{ score[side].team.name }}</span
      ><b>{{ score[side].points }}</b>
    </div>
    <ol>
      <li
        v-for="set in sets"
        :key="set.number"
        :class="{ current: set.number === score.setNumber }"
      >
        <small>第 {{ set.number }} 局</small
        ><span
          ><i :class="{ won: set.winner === 'home' }">{{ set.home }}</i
          >:<i :class="{ won: set.winner === 'away' }">{{ set.away }}</i></span
        >
      </li>
      <li v-if="note" class="note" :class="{ live }">{{ note }}</li>
    </ol>
  </div>
</template>

<style scoped>
.strip {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  background: linear-gradient(#171b20, var(--ink));
  color: var(--chalk);
}
.strip__team {
  --kit: var(--home);
  min-width: 0;
  height: 88px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 0 26px;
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
  font-size: clamp(1.1rem, 2.3vw, 1.7rem);
  font-weight: 650;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.strip__team b {
  font-family: var(--figures);
  font-size: 3.4rem;
  font-stretch: 94%;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  line-height: 1;
}
.strip ol {
  order: 2;
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0 16px;
  border-bottom: 3px solid #ffffff1f;
  list-style: none;
}
.strip li {
  display: grid;
  justify-items: center;
  gap: 7px;
  padding: 0 16px;
  color: var(--mist);
}
.strip li + li {
  border-left: 1px solid var(--edge);
}
.strip li.current {
  color: var(--chalk);
}
.strip li small {
  font-size: 0.78rem;
}
.strip li span {
  display: flex;
  gap: 4px;
  font-family: var(--figures);
  font-size: 1.1rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.strip i {
  font-style: normal;
}
.strip i.won {
  color: var(--chalk);
  font-weight: 750;
}
.strip .note {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.9rem;
  font-weight: 600;
  white-space: nowrap;
}
.strip .note.live {
  color: var(--chalk);
}
.strip .note.live::before {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--onair);
  box-shadow: 0 0 10px var(--onair);
  content: '';
}
@media (max-width: 760px) {
  .strip {
    grid-template-columns: 1fr 1fr;
  }
  .strip__team {
    height: 64px;
    padding: 0 14px;
  }
  .strip__team b {
    font-size: 2.3rem;
  }
  .strip ol {
    order: 4;
    grid-column: 1 / -1;
    height: 56px;
    justify-content: center;
    border: 0;
  }
}
</style>
