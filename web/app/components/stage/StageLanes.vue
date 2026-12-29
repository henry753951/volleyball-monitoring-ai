<script setup lang="ts">
import { computed } from 'vue'
import { playerLabel } from '~/utils/stage/stageText'

/**
 * Three touches in a row, one lane for each way: who passes, who sets, who hits. Lanes never cross,
 * the most frequent one is on top and the thickest.
 */
const props = defineProps<{
  rows: readonly { receiver: string; setter: string; attacker: string; count: number }[]
  /** All balls that are known, also those without a lane. */
  total: number
  still?: boolean
}>()
const LANES = 5
const COLUMNS = ['接發', '舉球', '攻擊'] as const
const lanes = computed(() =>
  props.rows.slice(0, LANES).map(row => ({
    count: row.count,
    share: row.count / props.rows[0]!.count,
    people: [row.receiver, row.setter, row.attacker].map(playerLabel),
  })),
)
const left = computed(() => props.total - lanes.value.reduce((sum, lane) => sum + lane.count, 0))
</script>

<template>
  <div class="lanes" :class="{ still }">
    <header>
      <em v-for="column in COLUMNS" :key="column">{{ column }}</em>
    </header>
    <ol>
      <li
        v-for="(lane, index) in lanes"
        :key="index"
        :style="{ '--i': index, '--share': lane.share }"
      >
        <i class="way" />
        <u v-if="!still" />
        <div v-for="(person, place) in lane.people" :key="place" :style="{ '--c': place }">
          <b>{{ person.number || '?' }}</b>
          <StageFit :text="person.name" :size="25" :width="176" :weight="640" :widest="102" />
        </div>
        <strong><StageCount :to="lane.count" :at="index * 3" :still="still" /><em>球</em></strong>
      </li>
    </ol>
    <p v-if="left > 0">其他組合共 {{ left }} 球</p>
  </div>
</template>

<style scoped>
.lanes {
  --columns: 176px 176px 176px 1fr;
}
header,
li {
  display: grid;
  grid-template-columns: var(--columns);
  align-items: center;
  column-gap: 52px;
}
header {
  height: 62px;
}
header em {
  color: #c3cad3;
  font-size: 28px;
  font-style: normal;
  font-weight: 600;
  text-align: center;
}
ol {
  display: grid;
  grid-auto-rows: 122px;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  position: relative;
  isolation: isolate;
}
/* From the first shirt to the last; the ball runs along it once. */
.way {
  position: absolute;
  z-index: -1;
  top: 44px;
  left: 88px;
  width: 456px;
  height: calc(6px + var(--share) * 34px);
  background: var(--kit);
  transform: translateY(-50%);
  transform-origin: left;
  animation: draw 0.7s calc(0.2s + var(--i) * 0.12s) cubic-bezier(0.4, 0, 0.2, 1) both;
}
u {
  position: absolute;
  top: 32px;
  left: 76px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #fff;
  animation: run 0.7s calc(0.2s + var(--i) * 0.12s) cubic-bezier(0.4, 0, 0.2, 1) both;
}
div {
  display: grid;
  justify-items: center;
  gap: 9px;
}
li div {
  animation: rise 0.34s calc(0.12s + var(--i) * 0.12s + var(--c) * 0.2s) both;
}
b {
  min-width: 88px;
  height: 78px;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  padding: 0 14px;
  background: #0b0d10;
  box-shadow: inset 0 -6px 0 var(--kit);
  font-size: 60px;
  font-stretch: 86%;
  font-weight: 830;
}
strong {
  align-self: start;
  padding-top: 8px;
  font-size: 74px;
  font-stretch: 88%;
  font-weight: 830;
  line-height: 72px;
  text-align: right;
  white-space: nowrap;
}
strong em {
  margin-left: 8px;
  color: #c3cad3;
  font-size: 28px;
  font-style: normal;
  font-weight: 600;
}
p {
  margin: 6px 0 0;
  color: #98a2ae;
  font-size: 26px;
  text-align: right;
}
@keyframes draw {
  from {
    transform: translateY(-50%) scaleX(0);
  }
}
@keyframes run {
  from {
    transform: none;
  }
  90% {
    opacity: 1;
  }
  to {
    opacity: 0;
    transform: translateX(456px);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
}
</style>
