<script setup lang="ts">
import { computed } from 'vue'
import type { StageScene } from '~/lib/stage/stageLink'
import { playerLabel } from '~/utils/stage/stageText'

/**
 * Three touches in a row, one lane for each way: the ball flies from who passes to who sets to who
 * hits. Lanes never cross, and the most frequent one is on top.
 */
const props = defineProps<{
  rows: readonly {
    ids: readonly string[]
    receiver: string
    setter: string
    attacker: string
    count: number
  }[]
  /** All balls that are known, also those without a lane. */
  total: number
  /** The set they are from; null is the whole match. */
  set?: number | null
  still?: boolean
}>()
const LANES = 5
const COLUMNS = ['接發', '舉球', '攻擊'] as const
/** The middle of each shirt, and how high a pass and a set fly. */
const X = [92, 338, 584] as const
const [Y, PASS, SET] = [62, 6, -10]
const WAY = `M${X[0] + 38} ${Y - 18} Q ${(X[0] + X[1]) / 2} ${PASS - 40} ${X[1] - 38} ${Y - 18} L ${X[1] + 38} ${Y - 18} Q ${(X[1] + X[2]) / 2} ${SET - 40} ${X[2] - 38} ${Y - 18}`
const ARCS = [
  `M${X[0] + 38} ${Y - 18} Q ${(X[0] + X[1]) / 2} ${PASS - 40} ${X[1] - 38} ${Y - 18}`,
  `M${X[1] + 38} ${Y - 18} Q ${(X[1] + X[2]) / 2} ${SET - 40} ${X[2] - 38} ${Y - 18}`,
]
/** The setter with what went to this attacker, the attacker with what came from this setter. */
function sceneOf([receiver, setter, attacker]: readonly string[], place: number): StageScene {
  if (!place) return { kind: 'player', rosterEntryId: receiver! }
  const balls = { set: props.set ?? null, rallyId: null }
  return place === 1
    ? {
        kind: 'player',
        rosterEntryId: setter!,
        balls: { ...balls, show: 'sets', with: attacker! },
      }
    : {
        kind: 'player',
        rosterEntryId: attacker!,
        balls: { ...balls, show: 'hits', with: setter! },
      }
}
const lanes = computed(() =>
  props.rows.slice(0, LANES).map(row => ({
    count: row.count,
    people: [row.receiver, row.setter, row.attacker].map((label, index) => ({
      to: sceneOf(row.ids, index),
      ...playerLabel(label),
    })),
  })),
)
const left = computed(() => props.total - lanes.value.reduce((sum, lane) => sum + lane.count, 0))
</script>

<template>
  <div class="lanes">
    <header>
      <em
        v-for="(column, place) in COLUMNS"
        :key="column"
        :style="{ left: `${X[place]! - 100}px` }"
        >{{ column }}</em
      >
    </header>
    <ol>
      <li v-for="(lane, index) in lanes" :key="index" :style="{ '--i': index }">
        <svg viewBox="0 0 820 122" aria-hidden="true">
          <path
            v-for="(arc, place) in ARCS"
            :key="place"
            class="way"
            :d="arc"
            pathLength="1"
            :style="{ '--c': place }"
          />
          <circle v-if="!still" class="flier" r="12" :style="{ offsetPath: `path('${WAY}')` }" />
        </svg>
        <StageJump
          v-for="(person, place) in lane.people"
          :key="place"
          class="person"
          :to="person.to"
          what="看這位球員"
          :style="{ left: `${X[place]! - 92}px`, '--c': place }"
        >
          <b>{{ person.number || '?' }}</b>
          <StageFit :text="person.name" :size="24" :width="184" :weight="640" :widest="102" />
        </StageJump>
        <strong><StageCount :to="lane.count" :at="index * 3" :still="still" /><em>球</em></strong>
      </li>
    </ol>
    <p v-if="left > 0">其他 {{ left }} 球</p>
  </div>
</template>

<style scoped>
header {
  position: relative;
  height: 66px;
}
header em {
  position: absolute;
  top: 20px;
  width: 200px;
  color: #c3cad3;
  font-size: 28px;
  font-style: normal;
  font-weight: 600;
  text-align: center;
}
ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  position: relative;
  height: 128px;
}
svg {
  position: absolute;
  inset: 0;
  width: 820px;
  height: 122px;
  overflow: visible;
}
.way {
  fill: none;
  stroke: var(--kit);
  stroke-linecap: round;
  stroke-width: 6;
  stroke-dasharray: 1 1;
  animation: draw 0.42s calc(0.24s + var(--i) * 0.16s + var(--c) * 0.46s)
    cubic-bezier(0.3, 0, 0.5, 1) both;
}
.flier {
  fill: #fff;
  pointer-events: none;
  offset-rotate: 0deg;
  animation: fly 0.92s calc(0.22s + var(--i) * 0.16s) linear both;
}
.person {
  position: absolute;
  top: 22px;
  width: 184px;
  display: grid;
  justify-items: center;
  gap: 8px;
  animation: rise 0.32s calc(0.12s + var(--i) * 0.16s + var(--c) * 0.42s) both;
}
.person b {
  width: 74px;
  height: 74px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--kit);
  color: var(--kit-ink);
  font-size: 46px;
  font-stretch: 84%;
  font-weight: 840;
}
strong {
  position: absolute;
  top: 26px;
  right: 0;
  font-size: 70px;
  font-stretch: 88%;
  font-weight: 830;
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
  margin: 4px 0 0;
  color: #98a2ae;
  font-size: 25px;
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
  92% {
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
