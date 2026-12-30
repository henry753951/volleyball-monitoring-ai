<script setup lang="ts">
import { playerLabel } from '~/utils/stage/stageText'
import type { Unit } from './StageUnits.vue'

/** Who gets the ball: a piece for every attack, solid when it won the point. */
defineProps<{
  rows: readonly {
    id: string
    attacker: string
    setter: string | null
    setterCount: number | null
    count: number
    won: number
  }[]
  /** The set they are from; null is the whole match. */
  set?: number | null
  still?: boolean
}>()
const unitsOf = (row: { count: number; won: number }): Unit[] =>
  Array.from({ length: row.count }, (_, index) => ({
    color: 'var(--kit)',
    hollow: index >= row.won,
  }))
</script>

<template>
  <ol :class="{ many: rows.length > 3 }">
    <li v-for="(row, index) in rows" :key="row.attacker" :style="{ '--i': index }">
      <b>{{ playerLabel(row.attacker).number }}</b>
      <div>
        <StageJump
          :to="{
            kind: 'player',
            rosterEntryId: row.id,
            balls: { show: 'hits', with: null, set: set ?? null, rallyId: null },
          }"
          what="看他的每一球"
        >
          <StageFit
            :text="playerLabel(row.attacker).name"
            :size="rows.length > 3 ? 36 : 46"
            :width="380"
            :weight="740"
            :widest="104"
          />
        </StageJump>
        <span><StageUnits :units="unitsOf(row)" :at="index" /></span>
        <small v-if="rows.length < 4 && row.setter && row.setterCount"
          >{{ row.setterCount }} 球由 {{ playerLabel(row.setter).number }} 號舉</small
        >
      </div>
      <strong>
        <StageCount :to="row.won" :at="index * 4" :still="still" /><em>／{{ row.count }}</em>
      </strong>
    </li>
  </ol>
</template>

<style scoped>
ol {
  display: grid;
  align-content: space-evenly;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: calc(var(--big, 190px) * 1.16) minmax(0, 1fr) auto;
  align-items: center;
  gap: 26px;
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * 0.09s) both;
}
.many {
  --big: 104px;
  --row: 34px;
}
b {
  font-size: var(--big, 190px);
  font-stretch: 80%;
  font-weight: 850;
  line-height: 0.85;
  text-align: center;
}
div {
  min-width: 0;
  display: grid;
  gap: 10px;
}
div > span:not(.fit) {
  height: var(--row, 54px);
}
small {
  color: #c3cad3;
  font-size: 28px;
  font-weight: 560;
}
strong {
  font-size: calc(var(--big, 190px) * 0.63);
  font-stretch: 86%;
  font-weight: 840;
}
em {
  color: #c3cad3;
  font-size: calc(var(--big, 190px) * 0.3);
  font-style: normal;
  font-weight: 640;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(36px);
  }
}
</style>
