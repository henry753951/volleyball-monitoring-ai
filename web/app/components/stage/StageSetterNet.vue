<script setup lang="ts">
import { computed } from 'vue'
import type { StageScene } from '~/lib/stage/stageLink'
import type { PlayerBalls } from '~/utils/stage/stageBalls'
import { playerLabel } from '~/utils/stage/stageText'

/**
 * The net as the team sees it: the setter below, and over the tape everybody who is set, in the
 * order in which they stand along the net. The larger the disc the more balls. Below, everybody
 * else who sets: one cell for each ball, with the number of whoever got it.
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
  /** Balls of setters who have no line of their own. */
  left?: number
  /** The set they are from; null is the whole match. */
  set?: number | null
  still?: boolean
}>()
const ballsOf = (
  rosterEntryId: string,
  show: PlayerBalls['show'],
  other: string | null = null,
): StageScene => ({
  kind: 'player',
  rosterEntryId,
  balls: { show, with: other, set: props.set ?? null, rallyId: null },
})
const [WIDTH, TAPE, SETTER_Y] = [820, 236, 424]
const COLUMN = 162
const [SMALL, LARGE] = [76, 148]
/** The width of the strips of the others, and of one ball in them. */
const [STRIP, CELL] = [420, 64]
const setter = computed(() => playerLabel(props.rows[0]?.setter ?? ''))
/** Every strip has the same measure, so a longer one means more balls. */
const strips = computed(() => {
  const others = props.others ?? []
  const most = Math.max(...others.map(other => other.count), 1)
  return others.map(other => {
    const known = other.targets.map(to => ({
      id: to.target,
      words: playerLabel(to.target).number || playerLabel(to.target).name,
      count: to.count,
    }))
    const rest = other.count - known.reduce((sum, to) => sum + to.count, 0)
    return {
      ...other,
      player: playerLabel(other.setter),
      width: Math.min(CELL * other.count, (STRIP * other.count) / most),
      parts: rest > 0 ? [...known, { id: 'rest', words: '其他', count: rest }] : known,
    }
  })
})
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
      :to="ballsOf(item.id, 'hits', item.setterId)"
      what="看給他的每一球"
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
      :to="rows[0] ? ballsOf(rows[0].setterId, 'sets') : null"
      what="看他舉的每一球"
      :style="{ top: `${SETTER_Y - 50}px` }"
    >
      <em>舉球</em>
      <b>{{ setter.number || '?' }}</b>
      <span>
        <StageFit :text="setter.name" :size="34" :width="230" :weight="700" :widest="106" />
        <small>{{ rows[0]?.choices }} 球</small>
      </span>
    </StageJump>
    <section v-if="strips.length">
      <header>
        <em>其他舉球員</em><em>球給了誰</em><em v-if="left">另有 {{ left }} 球</em>
      </header>
      <StageJump
        v-for="(strip, index) in strips"
        :key="strip.id"
        class="other"
        :to="ballsOf(strip.id, 'sets')"
        what="看他舉的每一球"
        :style="{ '--i': index }"
      >
        <b>{{ strip.player.number || '?' }}</b>
        <span class="other__who">
          <StageFit :text="strip.player.name" :size="27" :width="190" :weight="660" :widest="102" />
          <small>{{ strip.count }} 球</small>
        </span>
        <span class="strip" :style="{ width: `${strip.width}px` }">
          <i
            v-for="(part, place) in strip.parts"
            :key="part.id"
            :style="{ flexGrow: part.count, '--n': part.count, '--p': place }"
            ><u>{{ part.words }}</u></i
          >
        </span>
      </StageJump>
    </section>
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
  /* It stays where it landed, on the one who can be pressed. */
  pointer-events: none;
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
section {
  position: absolute;
  top: 500px;
  right: 0;
  left: 0;
  border-top: 2px solid #ffffff26;
}
section header {
  height: 42px;
  display: grid;
  grid-template-columns: 384px 1fr auto;
  align-items: center;
}
section header em {
  color: #98a2ae;
  font-size: 22px;
  font-style: normal;
  font-weight: 600;
}
.other {
  width: 100%;
  height: 62px;
  display: grid;
  grid-template-columns: 78px 292px minmax(0, 1fr);
  align-items: center;
  gap: 7px;
  animation: rise 0.36s calc(0.9s + var(--i) * 0.08s) both;
}
.other b {
  font-size: 46px;
  font-stretch: 84%;
  font-weight: 810;
  text-align: center;
}
.other__who {
  display: grid;
  grid-template-columns: 196px auto;
  align-items: center;
}
.strip {
  height: 46px;
  display: flex;
  gap: 5px;
  animation: grow 0.5s calc(1s + var(--i) * 0.1s) cubic-bezier(0.2, 0, 0, 1) both;
}
/* One player, one block; the marks in it are the balls. Every next one is a shade darker. */
.strip i {
  min-width: 42px;
  flex-basis: 0;
  display: grid;
  place-items: center;
  background:
    repeating-linear-gradient(
      90deg,
      transparent 0 calc(100% / var(--n) - 2px),
      #0b0d1066 calc(100% / var(--n) - 2px) calc(100% / var(--n))
    ),
    color-mix(in oklab, var(--kit) calc(100% - var(--p) * 13%), #0b0d10);
  color: var(--kit-ink);
  font-size: 29px;
  font-stretch: 88%;
  font-style: normal;
  font-weight: 800;
  white-space: nowrap;
}
.strip u {
  min-width: 42px;
  width: calc(100% / var(--n));
  justify-self: start;
  text-align: center;
  text-decoration: none;
}
@keyframes grow {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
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
