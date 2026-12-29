<script setup lang="ts">
import { computed } from 'vue'
import { playerLabel } from '~/utils/stage/stageText'

/** One setter and where the balls fly; below, everybody else who sets, each with their targets. */
const props = defineProps<{
  rows: readonly {
    id: string
    setterId: string
    setter: string
    target: string
    ratio: number
    count: number
    choices: number
    won: number
  }[]
  others?: readonly {
    id: string
    setter: string
    count: number
    targets: readonly { target: string; count: number }[]
  }[]
  still?: boolean
}>()
const ROW = 66
const TOP = 14
const height = computed(() => 700 - (props.others?.length ? props.others.length * ROW + 34 : 0))
const HUB_X = 132
const TARGET_X = 420
const hub = computed(() => TOP + height.value / 2 - 44)
const setter = computed(() => playerLabel(props.rows[0]?.setter ?? ''))
const ways = computed(() => {
  const step = height.value / props.rows.length
  return props.rows.map((row, index) => {
    const y = TOP + step * (index + 0.5)
    const from = hub.value
    // As a set flies: up from the hands, over the top, and down to the one who hits.
    const top = Math.min(from, y) - 46
    return {
      ...row,
      y,
      player: playerLabel(row.target),
      way: `M${HUB_X} ${from} C ${HUB_X + 150} ${from + (top - from) * 1.1} ${TARGET_X - 110} ${top} ${TARGET_X} ${y}`,
    }
  })
})
</script>

<template>
  <div class="fan">
    <svg viewBox="0 0 820 732" aria-hidden="true">
      <g v-for="(row, index) in ways" :key="row.target" :style="{ '--i': index }">
        <path class="way" :d="row.way" pathLength="1" />
        <circle class="land" :cx="TARGET_X" :cy="row.y" r="9" />
        <circle v-if="!still" class="flier" r="13" :style="{ offsetPath: `path('${row.way}')` }" />
      </g>
      <circle class="hub" :cx="HUB_X" :cy="hub" r="96" :style="{ '--y': `${hub}px` }" />
    </svg>
    <StageJump
      class="setter"
      :to="rows[0] ? { kind: 'player', rosterEntryId: rows[0].setterId } : null"
      what="看這位球員"
      :style="{ left: `${HUB_X - 130}px`, top: `${hub - 96}px` }"
    >
      <b>{{ setter.number || '舉' }}</b>
      <StageFit :text="setter.name" :size="32" :width="250" :weight="680" :widest="104" />
      <small>舉 {{ rows[0]?.choices }} 球</small>
    </StageJump>
    <StageJump
      v-for="(row, index) in ways"
      :key="row.target"
      class="target"
      :to="{ kind: 'player', rosterEntryId: row.id }"
      what="看這位球員"
      :style="{ top: `${row.y - 40}px`, '--i': index }"
    >
      <b>{{ row.player.number }}</b>
      <span>
        <StageFit :text="row.player.name" :size="30" :width="150" :weight="640" :widest="104" />
        <small>{{ row.count }} 球，得 {{ row.won }} 分</small>
      </span>
      <strong
        ><StageCount :to="Math.round(row.ratio * 100)" suffix="%" :at="index * 4" :still="still"
      /></strong>
    </StageJump>
    <ul v-if="others?.length">
      <li v-for="(other, index) in others" :key="other.id" :style="{ '--i': index }">
        <StageJump
          class="other"
          :to="{ kind: 'player', rosterEntryId: other.id }"
          what="看這位球員"
        >
          <b>{{ playerLabel(other.setter).number || '舉' }}</b>
          <StageFit
            :text="playerLabel(other.setter).name"
            :size="28"
            :width="196"
            :weight="660"
            :widest="102"
          />
        </StageJump>
        <small>舉 {{ other.count }} 球</small>
        <p>
          <span v-for="to in other.targets" :key="to.target"
            >{{ playerLabel(to.target).number || playerLabel(to.target).name }} 號<em>{{
              to.count
            }}</em></span
          >
        </p>
      </li>
    </ul>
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
/* A flight, drawn as everywhere: one thin line that the ball leaves behind. */
.way {
  fill: none;
  stroke: var(--kit);
  stroke-linecap: round;
  stroke-width: 6;
  stroke-dasharray: 1 1;
  animation: draw 0.7s calc(0.24s + var(--i) * 0.14s) cubic-bezier(0.3, 0, 0.5, 1) both;
}
.land {
  fill: var(--kit);
  animation: show 0.2s calc(0.86s + var(--i) * 0.14s) both;
}
.flier {
  fill: #fff;
  offset-rotate: 0deg;
  animation: fly 0.7s calc(0.24s + var(--i) * 0.14s) cubic-bezier(0.3, 0, 0.5, 1) both;
}
.hub {
  fill: var(--kit);
  stroke: #0b0d10;
  stroke-width: 12;
  transform-origin: 132px var(--y);
  animation: pop 0.4s 0.1s cubic-bezier(0.2, 1.3, 0.4, 1) both;
}
.setter {
  position: absolute;
  width: 260px;
  display: grid;
  justify-items: center;
  gap: 14px;
  animation: show 0.3s 0.24s both;
}
.setter b {
  height: 192px;
  display: grid;
  place-items: center;
  color: var(--kit-ink);
  font-size: 120px;
  font-stretch: 84%;
  font-weight: 850;
}
.setter small {
  color: #c3cad3;
  font-size: 27px;
  font-weight: 600;
}
.target {
  position: absolute;
  right: 0;
  left: 446px;
  height: 80px;
  display: grid;
  grid-template-columns: 78px minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  animation: rise 0.36s calc(0.66s + var(--i) * 0.14s) both;
}
.target b {
  font-size: 66px;
  font-stretch: 84%;
  font-weight: 830;
  text-align: center;
}
.target > span {
  min-width: 0;
  display: grid;
  gap: 9px;
}
.target small {
  color: #c3cad3;
  font-size: 23px;
  font-weight: 580;
  white-space: nowrap;
}
.target strong {
  font-size: 58px;
  font-stretch: 86%;
  font-weight: 820;
}
ul {
  position: absolute;
  right: 0;
  bottom: -14px;
  left: 0;
  margin: 0;
  padding: 10px 0 0;
  border-top: 2px solid #ffffff26;
  list-style: none;
}
li {
  height: 66px;
  display: grid;
  grid-template-columns: 290px 122px minmax(0, 1fr);
  align-items: center;
  gap: 16px;
  animation: rise 0.36s calc(0.9s + var(--i) * 0.08s) both;
}
.other {
  display: grid;
  grid-template-columns: 78px minmax(0, 1fr);
  align-items: center;
  gap: 14px;
}
.other b {
  font-size: 50px;
  font-stretch: 84%;
  font-weight: 810;
  text-align: center;
}
li small {
  color: #c3cad3;
  font-size: 25px;
  font-weight: 580;
  white-space: nowrap;
}
li p {
  display: flex;
  justify-content: flex-end;
  gap: 26px;
  margin: 0;
}
li p span {
  color: #c3cad3;
  font-size: 26px;
  font-weight: 600;
  white-space: nowrap;
}
li p em {
  margin-left: 10px;
  color: #fff;
  font-size: 36px;
  font-style: normal;
  font-weight: 800;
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
  88% {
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
@keyframes show {
  from {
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
