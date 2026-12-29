<script setup lang="ts">
import { computed } from 'vue'
import { playerLabel } from '~/utils/stage/stageText'

/**
 * The net as the team sees it: the setter below, and over the tape everybody who is set, in the
 * order in which they stand along the net. The larger the disc the more balls. Below, everybody
 * else who sets.
 */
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
    along: number | null
  }[]
  others?: readonly {
    id: string
    setter: string
    count: number
    targets: readonly { target: string; count: number }[]
  }[]
  still?: boolean
}>()
const [WIDTH, TAPE, SETTER_Y] = [820, 236, 424]
const COLUMN = 162
const [SMALL, LARGE] = [76, 148]
const setter = computed(() => playerLabel(props.rows[0]?.setter ?? ''))
const targets = computed(() => {
  const most = Math.max(...props.rows.map(row => row.ratio), 0.01)
  const row = props.rows.toSorted((a, b) => (a.along ?? 0.5) - (b.along ?? 0.5))
  // Everybody where they hit, but never two over each other.
  const left = (index: number) => COLUMN * (index + 0.5)
  const right = (index: number) => WIDTH - COLUMN * (row.length - index - 0.5)
  let before = -Infinity
  return row.map((item, index) => {
    const wish = Math.max(before + COLUMN, (item.along ?? 0.5) * WIDTH, left(index))
    const x = (before = Math.min(wish, right(index)))
    const size = SMALL + (LARGE - SMALL) * Math.sqrt(item.ratio / most)
    const y = TAPE - 14 - size / 2
    return {
      ...item,
      x,
      y,
      size,
      player: playerLabel(item.target),
      way: `M${WIDTH / 2} ${SETTER_Y - 60} L ${x} ${y}`,
    }
  })
})
</script>

<template>
  <div class="net">
    <i class="tape" :style="{ top: `${TAPE}px` }" />
    <i class="mesh" :style="{ top: `${TAPE + 8}px` }" />
    <StageJump
      v-for="(item, index) in targets"
      :key="item.id"
      class="target"
      :to="{ kind: 'player', rosterEntryId: item.id }"
      what="看這位球員"
      :style="{ left: `${item.x - COLUMN / 2}px`, width: `${COLUMN}px`, '--i': index }"
    >
      <span class="share" :style="{ height: `${item.y - item.size / 2 - 8}px` }"
        ><StageCount :to="Math.round(item.ratio * 100)" suffix="%" :at="index * 3" :still="still"
      /></span>
      <b
        :style="{
          width: `${item.size}px`,
          height: `${item.size}px`,
          fontSize: `${item.size * 0.56}px`,
        }"
        >{{ item.player.number || '?' }}</b
      >
      <span class="who">
        <StageFit
          :text="item.player.name"
          :size="25"
          :width="COLUMN - 14"
          :weight="660"
          :widest="102"
        />
        <small>{{ item.count }} 球　{{ item.won }} 分</small>
      </span>
    </StageJump>
    <template v-if="!still">
      <i
        v-for="(item, index) in targets"
        :key="item.id"
        class="ball"
        :style="{ offsetPath: `path('${item.way}')`, '--i': index }"
      />
    </template>
    <StageJump
      class="setter"
      :to="rows[0] ? { kind: 'player', rosterEntryId: rows[0].setterId } : null"
      what="看這位球員"
      :style="{ top: `${SETTER_Y - 50}px` }"
    >
      <em>舉球</em>
      <b>{{ setter.number || '?' }}</b>
      <span>
        <StageFit :text="setter.name" :size="34" :width="230" :weight="700" :widest="106" />
        <small>{{ rows[0]?.choices }} 球</small>
      </span>
    </StageJump>
    <ul v-if="others?.length">
      <li v-for="(other, index) in others" :key="other.id" :style="{ '--i': index }">
        <StageJump
          class="other"
          :to="{ kind: 'player', rosterEntryId: other.id }"
          what="看這位球員"
        >
          <b>{{ playerLabel(other.setter).number || '?' }}</b>
          <StageFit
            :text="playerLabel(other.setter).name"
            :size="27"
            :width="210"
            :weight="660"
            :widest="102"
          />
        </StageJump>
        <small>{{ other.count }} 球</small>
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
.tape {
  position: absolute;
  right: 0;
  left: 0;
  height: 8px;
  background: #f2f4f6;
  animation: open 0.4s cubic-bezier(0.2, 0, 0, 1) both;
}
.mesh {
  position: absolute;
  right: 0;
  left: 0;
  height: 96px;
  background:
    repeating-linear-gradient(90deg, #ffffff1a 0 1.5px, transparent 1.5px 20px),
    repeating-linear-gradient(0deg, #ffffff1a 0 1.5px, transparent 1.5px 20px);
  animation: show 0.4s 0.2s both;
}
.target {
  position: absolute;
  top: 0;
  display: grid;
  justify-items: center;
  animation: show 0.24s calc(0.5s + var(--i) * 0.12s) both;
}
.share {
  display: grid;
  align-items: end;
  font-size: 46px;
  font-stretch: 86%;
  font-weight: 830;
  line-height: 0.95;
}
.target b {
  display: grid;
  place-items: center;
  margin: 8px 0 22px;
  border-radius: 50%;
  background: var(--kit);
  color: var(--kit-ink);
  font-stretch: 84%;
  font-weight: 850;
  animation: land 0.34s calc(0.62s + var(--i) * 0.12s) cubic-bezier(0.2, 1.4, 0.4, 1) both;
}
.who {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 16px 0;
}
small {
  color: #c3cad3;
  font-size: 25px;
  font-weight: 600;
  white-space: nowrap;
}
.ball {
  position: absolute;
  top: 0;
  left: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #fff;
  animation: fly 0.46s calc(0.24s + var(--i) * 0.12s) cubic-bezier(0.3, 0, 0.6, 1) both;
}
.setter {
  position: absolute;
  right: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  animation: show 0.3s 0.1s both;
}
.setter em {
  color: #c3cad3;
  font-size: 28px;
  font-style: normal;
  font-weight: 600;
}
.setter b {
  width: 104px;
  height: 104px;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  border: 7px solid var(--kit);
  border-radius: 50%;
  background: #0b0d10;
  font-size: 58px;
  font-stretch: 84%;
  font-weight: 850;
}
.setter > span {
  display: grid;
  gap: 10px;
}
ul {
  position: absolute;
  top: 508px;
  right: 0;
  left: 0;
  margin: 0;
  padding: 8px 0 0;
  border-top: 2px solid #ffffff26;
  list-style: none;
}
li {
  height: 64px;
  display: grid;
  grid-template-columns: 304px 92px minmax(0, 1fr);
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
  font-size: 48px;
  font-stretch: 84%;
  font-weight: 810;
  text-align: center;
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
@keyframes open {
  from {
    transform: scaleX(0);
  }
}
@keyframes land {
  from {
    transform: scale(0.4);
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
