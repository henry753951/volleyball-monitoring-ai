<script setup lang="ts">
import { computed } from 'vue'
import { playerLabel } from '~/utils/stage/stageText'

/** One setter and where the balls go: the wider the way, the more often it is taken. */
const props = defineProps<{
  rows: readonly { setter: string; target: string; ratio: number; count: number; choices: number }[]
  still?: boolean
}>()
const TOP = 26
const HEIGHT = 700
const HUB = { x: 150, y: TOP + HEIGHT / 2 - 34 }
const TARGET_X = 470
const setter = computed(() => playerLabel(props.rows[0]?.setter ?? ''))
const ways = computed(() => {
  const step = HEIGHT / props.rows.length
  return props.rows.map((row, index) => {
    const y = TOP + step * (index + 0.5)
    return {
      ...row,
      y,
      player: playerLabel(row.target),
      width: 8 + row.ratio * 74,
      way: `M${HUB.x} ${HUB.y} C ${HUB.x + 190} ${HUB.y} ${TARGET_X - 190} ${y} ${TARGET_X} ${y}`,
    }
  })
})
</script>

<template>
  <div class="fan">
    <svg viewBox="0 0 820 732" aria-hidden="true">
      <g v-for="(row, index) in ways" :key="row.target" :style="{ '--i': index }">
        <path class="way" :d="row.way" :stroke-width="row.width" pathLength="1" />
        <circle v-if="!still" class="ball" r="13" :style="{ offsetPath: `path('${row.way}')` }" />
      </g>
      <circle class="hub" :cx="HUB.x" :cy="HUB.y" r="112" />
    </svg>
    <div class="setter" :style="{ left: `${HUB.x - 130}px`, top: `${HUB.y - 112}px` }">
      <b>{{ setter.number || '舉' }}</b>
      <StageFit :text="setter.name" :size="34" :width="250" :weight="680" :widest="104" />
      <small>舉 {{ rows[0]?.choices }} 球</small>
    </div>
    <div
      v-for="(row, index) in ways"
      :key="row.target"
      class="target"
      :style="{ top: `${row.y - 60}px`, '--i': index }"
    >
      <b>{{ row.player.number }}</b>
      <StageFit
        class="name"
        :text="row.player.name"
        :size="32"
        :width="190"
        :weight="620"
        :widest="104"
      />
      <strong
        ><StageCount :to="Math.round(row.ratio * 100)" suffix="%" :at="index * 4" :still="still"
      /></strong>
      <small>{{ row.count }} 球</small>
    </div>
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
.way {
  fill: none;
  stroke: var(--kit);
  stroke-linecap: butt;
  stroke-dasharray: 1 1;
  opacity: 0.85;
  animation: draw 0.6s calc(0.24s + var(--i) * 0.11s) cubic-bezier(0.4, 0, 0.2, 1) both;
}
.ball {
  fill: #fffbe6;
  stroke: #0b0d10;
  stroke-width: 3;
  offset-rotate: 0deg;
  animation: fly 0.6s calc(0.24s + var(--i) * 0.11s) cubic-bezier(0.4, 0, 0.2, 1) both;
}
.hub {
  fill: var(--kit);
  stroke: #0b0d10;
  stroke-width: 12;
  transform-origin: 150px 342px;
  animation: pop 0.4s 0.1s cubic-bezier(0.2, 1.3, 0.4, 1) both;
}
.setter {
  position: absolute;
  width: 260px;
  display: grid;
  justify-items: center;
  gap: 14px;
  text-align: center;
  animation: rise 0.4s 0.16s both;
}
.setter b {
  height: 236px;
  display: grid;
  place-items: center;
  color: var(--kit-ink);
  font-size: 138px;
  font-stretch: 84%;
  font-weight: 840;
}
small {
  color: #c3cad3;
  font-size: 30px;
  font-weight: 580;
}
.target {
  position: absolute;
  right: 0;
  left: 488px;
  height: 120px;
  display: grid;
  grid-template-rows: 78px 36px;
  grid-template-columns: 1fr auto;
  grid-auto-flow: column;
  align-items: center;
  animation: rise 0.4s calc(0.5s + var(--i) * 0.11s) both;
}
.target b {
  font-size: 84px;
  font-stretch: 86%;
  font-weight: 820;
}
.target strong {
  font-size: 68px;
  font-stretch: 86%;
  font-weight: 800;
  text-align: right;
}
.target small {
  text-align: right;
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
@keyframes pop {
  from {
    transform: scale(0);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
</style>
