<script setup lang="ts">
import { playerLabel } from '~/utils/stage/stageText'
import type { Unit } from './StageUnits.vue'

/** Who gets the ball: a piece for every attack, solid when it won the point. */
defineProps<{
  rows: readonly {
    attacker: string
    setter: string | null
    setterCount: number | null
    count: number
    won: number
  }[]
  still?: boolean
}>()
const unitsOf = (row: { count: number; won: number }): Unit[] =>
  Array.from({ length: row.count }, (_, index) => ({
    color: 'var(--kit)',
    hollow: index >= row.won,
  }))
</script>

<template>
  <ol>
    <li v-for="(row, index) in rows" :key="row.attacker" :style="{ '--i': index }">
      <b>{{ playerLabel(row.attacker).number }}</b>
      <div>
        <StageFit
          :text="playerLabel(row.attacker).name"
          :size="46"
          :width="380"
          :weight="740"
          :widest="104"
        />
        <span><StageUnits :units="unitsOf(row)" :at="index" /></span>
        <small v-if="row.setter && row.setterCount"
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
  grid-template-columns: 220px minmax(0, 1fr) auto;
  align-items: center;
  gap: 26px;
  animation: rise var(--board-in) calc(var(--board-delay) + var(--i) * 0.09s) both;
}
b {
  font-size: 190px;
  font-stretch: 80%;
  font-weight: 850;
  line-height: 0.85;
  text-align: center;
}
div {
  min-width: 0;
  display: grid;
  gap: 18px;
}
div > span:not(.fit) {
  height: 54px;
}
small {
  color: #c3cad3;
  font-size: 28px;
  font-weight: 560;
}
strong {
  font-size: 120px;
  font-stretch: 86%;
  font-weight: 840;
}
em {
  color: #c3cad3;
  font-size: 56px;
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
