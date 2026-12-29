<script setup lang="ts">
import { computed } from 'vue'
import { playerLabel } from '~/utils/stage/stageText'

/**
 * The balls of a team as streams from hand to hand. Everybody stands once in every column, as tall
 * as the balls that went through; so all of them can be seen, not only those with the most.
 */
const props = defineProps<{
  columns: readonly string[]
  /** One way of the ball: a person for every column, and how often. */
  rows: readonly { people: readonly string[]; count: number }[]
  /** All balls that are known, also those for which there is no room. */
  total: number
  still?: boolean
}>()
const [WIDTH, TOP, HEIGHT] = [820, 84, 612]
/** The plate with the number has to fit, however few balls somebody had. */
const [LEAST, GAP, BAR] = [66, 14, 14]
const PLATE = 168

const picture = computed(() => {
  const totals = props.columns.map((_, column) => {
    const sums = new Map<string, number>()
    for (const { people, count } of props.rows)
      sums.set(people[column]!, (sums.get(people[column]!) ?? 0) + count)
    return [...sums].toSorted((a, b) => b[1] - a[1])
  })
  const all = props.rows.reduce((sum, row) => sum + row.count, 0) || 1
  // The thickest streams that leave room for everybody in every column.
  const fits = (unit: number) =>
    totals.every(
      column =>
        column.reduce((sum, [, count]) => sum + Math.max(LEAST, count * unit) + GAP, -GAP) <=
        HEIGHT,
    )
  let unit = HEIGHT / all
  while (unit > 0.5 && !fits(unit)) unit *= 0.94
  const step = (WIDTH - PLATE) / (props.columns.length - 1)
  const nodes = totals.map((column, place) => {
    const heights = column.map(([, count]) => Math.max(LEAST, count * unit))
    const used = heights.reduce((sum, height) => sum + height + GAP, -GAP)
    const spare = Math.min(60, (HEIGHT - used) / (column.length + 1))
    let y = TOP + (HEIGHT - used - spare * (column.length - 1)) / 2
    return new Map(
      column.map(([id, count], index) => {
        const middle = y + heights[index]! / 2
        y += heights[index]! + GAP + spare
        const node = {
          id,
          count,
          x: PLATE / 2 + place * step,
          y: middle,
          height: count * unit,
          rank: index,
          // Where the next stream comes in and goes out.
          into: middle - (count * unit) / 2,
          from: middle - (count * unit) / 2,
          ...playerLabel(id),
        }
        return [id, node]
      }),
    )
  })
  const turns = props.rows.map(row => ({ ...row, y: row.people.map(() => [0, 0]) }))
  // At every person the streams lie in the order of the people they come from and go to.
  for (let column = 0; column < props.columns.length; column++)
    for (const [way, other] of [
      ['into', column - 1],
      ['from', column + 1],
    ] as const) {
      const next = nodes[other]
      if (!next) continue
      for (const turn of turns.toSorted(
        (a, b) => next.get(a.people[other]!)!.y - next.get(b.people[other]!)!.y,
      )) {
        const node = nodes[column]!.get(turn.people[column]!)!
        const height = turn.count * unit
        turn.y[column]![way === 'into' ? 0 : 1] = node[way] + height / 2
        node[way] += height
      }
    }
  const streams = turns.flatMap((turn, index) =>
    props.columns.slice(1).map((_, column) => {
      const [a, b] = [nodes[column]!, nodes[column + 1]!]
      const [from, to] = [a.get(turn.people[column]!)!, b.get(turn.people[column + 1]!)!]
      const [y1, y2] = [turn.y[column]![1]!, turn.y[column + 1]![0]!]
      const bend = (to.x - from.x) * 0.48
      return {
        key: `${index}-${column}`,
        order: index,
        column,
        width: Math.max(3, turn.count * unit),
        // One shade for every setter, so that their balls can be told apart.
        shade: nodes[props.columns.length - 2]!.get(turn.people[props.columns.length - 2]!)!.rank,
        way: `M${from.x} ${y1} C ${from.x + bend} ${y1} ${to.x - bend} ${y2} ${to.x} ${y2}`,
      }
    }),
  )
  return { nodes: nodes.map(column => [...column.values()]), streams, left: props.total - all }
})
</script>

<template>
  <div class="streams">
    <svg :viewBox="`0 0 ${WIDTH} 732`" aria-hidden="true">
      <path
        v-for="stream in picture.streams"
        :key="stream.key"
        class="stream"
        :class="`shade-${Math.min(3, stream.shade)}`"
        :d="stream.way"
        :stroke-width="stream.width"
        :style="{ '--i': stream.order, '--c': stream.column }"
        pathLength="1"
      />
      <template v-for="(column, place) in picture.nodes" :key="place">
        <rect
          v-for="node in column"
          :key="node.id"
          class="bar"
          :x="node.x - BAR / 2"
          :y="node.y - node.height / 2"
          :width="BAR"
          :height="node.height"
        />
      </template>
      <template v-if="!still">
        <circle
          v-for="stream in picture.streams"
          :key="stream.key"
          class="flier"
          :style="{
            offsetPath: `path('${stream.way}')`,
            '--i': stream.order,
            '--c': stream.column,
          }"
          r="9"
        />
      </template>
    </svg>
    <template v-for="(column, place) in picture.nodes" :key="columns[place]">
      <em :style="{ left: `${column[0]!.x - 100}px` }">{{ columns[place] }}</em>
      <div
        v-for="node in column"
        :key="node.id"
        class="person"
        :style="{ left: `${node.x - PLATE / 2}px`, top: `${node.y - LEAST / 2}px`, '--c': place }"
      >
        <b>{{ node.number || '?' }}</b>
        <span>
          <StageFit :text="node.name" :size="23" :width="88" :weight="660" :widest="100" />
          <small>{{ node.count }} 球</small>
        </span>
      </div>
    </template>
    <p v-if="picture.left > 0">另有 {{ picture.left }} 球走別的路</p>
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
  --shade: var(--kit);
  fill: none;
  stroke: var(--shade);
  stroke-dasharray: 1 1;
  opacity: 0.72;
  animation: draw 0.5s calc(0.24s + var(--c) * 0.4s + var(--i) * 0.035s)
    cubic-bezier(0.4, 0, 0.2, 1) both;
}
.shade-1 {
  --shade: color-mix(in srgb, var(--kit) 52%, #fff);
}
.shade-2 {
  --shade: color-mix(in srgb, var(--kit) 50%, #14181d);
}
.shade-3 {
  --shade: #6c7682;
}
.bar {
  fill: #fff;
}
.flier {
  fill: #fff;
  offset-rotate: 0deg;
  animation: fly 0.5s calc(0.24s + var(--c) * 0.4s + var(--i) * 0.035s) cubic-bezier(0.4, 0, 0.2, 1)
    both;
}
em {
  position: absolute;
  top: 34px;
  width: 200px;
  color: #c3cad3;
  font-size: 28px;
  font-style: normal;
  font-weight: 600;
  text-align: center;
}
.person {
  position: absolute;
  width: 168px;
  height: 66px;
  box-sizing: border-box;
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 0 8px 0 4px;
  background: #0b0d10;
  animation: rise 0.36s calc(0.12s + var(--c) * 0.4s) both;
}
.person b {
  font-size: 50px;
  font-stretch: 84%;
  font-weight: 840;
  text-align: center;
}
.person span {
  display: grid;
  gap: 6px;
}
small {
  color: #c3cad3;
  font-size: 21px;
  font-weight: 600;
}
p {
  position: absolute;
  right: 0;
  bottom: -14px;
  margin: 0;
  color: #98a2ae;
  font-size: 24px;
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
  85% {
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
    transform: translateY(18px);
  }
}
</style>
