<script setup lang="ts">
import { computed } from 'vue'
import { playerLabel } from '~/utils/stage/stageText'

/** Three touches in a row that came again and again: who passes, who sets, who hits, as one stream. */
const props = defineProps<{
  rows: readonly { receiver: string; setter: string; attacker: string; count: number }[]
  still?: boolean
}>()
const COLUMNS = [
  { key: 'receiver', label: '接發', x: 110 },
  { key: 'setter', label: '舉球', x: 410 },
  { key: 'attacker', label: '攻擊', x: 710 },
] as const
const TOP = 110
const HEIGHT = 560
const NODE = 52
/** Everybody once in every column, spread over its height. */
const nodes = computed(() =>
  COLUMNS.map(({ key, x, label }) => {
    const names = [...new Set(props.rows.map(row => row[key]))]
    return {
      label,
      x,
      people: names.map((name, index) => ({
        id: name,
        x,
        y: TOP + (HEIGHT * (index + 0.5)) / names.length - 20,
        ...playerLabel(name),
      })),
    }
  }),
)
const at = (column: number, name: string) =>
  nodes.value[column]!.people.find(person => person.id === name)!
const timesOf = (attacker: string) =>
  props.rows.reduce((sum, row) => sum + (row.attacker === attacker ? row.count : 0), 0)
const streams = computed(() =>
  props.rows.map(row => {
    const [a, b, c] = [at(0, row.receiver), at(1, row.setter), at(2, row.attacker)]
    return {
      ...row,
      way: `M${a.x} ${a.y} C ${a.x + 150} ${a.y} ${b.x - 150} ${b.y} ${b.x} ${b.y} S ${c.x - 150} ${c.y} ${c.x} ${c.y}`,
    }
  }),
)
</script>

<template>
  <div class="chains">
    <svg viewBox="0 0 820 732" aria-hidden="true">
      <g v-for="(row, index) in streams" :key="index" :style="{ '--i': index }">
        <path class="stream" :d="row.way" :stroke-width="10 + row.count * 9" pathLength="1" />
        <circle v-if="!still" class="ball" r="13" :style="{ offsetPath: `path('${row.way}')` }" />
      </g>
    </svg>
    <template v-for="(column, place) in nodes" :key="column.label">
      <em :style="{ left: `${column.x - 100}px` }">{{ column.label }}</em>
      <div
        v-for="person in column.people"
        :key="person.id"
        class="person"
        :style="{ left: `${person.x - 110}px`, top: `${person.y - NODE}px`, '--i': place }"
      >
        <b>{{ person.number || '?' }}</b>
        <StageFit :text="person.name" :size="30" :width="214" :weight="640" :widest="104" />
        <small v-if="column.label === '攻擊'">{{ timesOf(person.id) }} 次</small>
      </div>
    </template>
  </div>
</template>

<style scoped>
svg {
  position: absolute;
  inset: 0;
  width: 820px;
  height: 732px;
  overflow: visible;
}
.stream {
  fill: none;
  stroke: var(--kit);
  stroke-dasharray: 1 1;
  opacity: 0.7;
  animation: draw 0.9s calc(0.22s + var(--i) * 0.16s) cubic-bezier(0.4, 0, 0.2, 1) both;
}
.ball {
  fill: #fffbe6;
  stroke: #0b0d10;
  stroke-width: 3;
  offset-rotate: 0deg;
  animation: fly 0.9s calc(0.22s + var(--i) * 0.16s) cubic-bezier(0.4, 0, 0.2, 1) both;
}
em {
  position: absolute;
  top: 34px;
  width: 200px;
  color: #c3cad3;
  font-size: 30px;
  font-style: normal;
  font-weight: 600;
  text-align: center;
}
.person {
  position: absolute;
  width: 220px;
  display: grid;
  justify-items: center;
  gap: 11px;
  animation: rise 0.4s calc(0.14s + var(--i) * 0.24s) both;
}
.person b {
  width: 104px;
  height: 104px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--kit);
  box-shadow: 0 0 0 9px #0b0d10;
  color: var(--kit-ink);
  font-size: 62px;
  font-stretch: 84%;
  font-weight: 820;
}
small {
  margin-top: -4px;
  color: #c3cad3;
  font-size: 28px;
  font-weight: 600;
}
@keyframes draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes fly {
  from {
    offset-distance: 0%;
  }
  90% {
    opacity: 1;
  }
  to {
    offset-distance: 100%;
    opacity: 0;
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
</style>
