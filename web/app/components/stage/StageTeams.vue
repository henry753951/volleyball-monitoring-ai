<script setup lang="ts">
import { MOVE_CSS } from '~/lib/stageMotion'
import { fitText } from '~/utils/stageText'
import type { StageScore } from '~/utils/stagePresentation'

/**
 * The two team plates. They are never replaced: the small score in the corner grows into the
 * headline of a board and shrinks back, so the eye can follow the teams from scene to scene.
 */
export type TeamsPose = 'corner' | 'card' | 'board' | 'home' | 'away' | 'hidden'
type Side = 'home' | 'away'

const props = defineProps<{
  score: StageScore
  pose: TeamsPose
  /** The big figure on a board: sets won, or the points of one set. */
  figure: 'sets' | 'points'
  still?: boolean
}>()

const WEIGHT = 720
const names = {
  home: computed(() => props.score.home.team.name),
  away: computed(() => props.score.away.team.name),
}
const widths = {
  home: useTextWidths(() => names.home.value, WEIGHT),
  away: useTextWidths(() => names.away.value, WEIGHT),
}

interface Plate {
  x: number
  y: number
  width: number
  height: number
  name: number
  figure: { width: number; value: number; side: 'left' | 'right' } | null
  align: 'left' | 'center' | 'right'
  sets: boolean
  /** Over a picture the name needs a panel, on a board it stands free. */
  panel: boolean
  pad: number
}
const DOTS = 62
const EDGE = 5

function plate(side: Side): Plate {
  const home = side === 'home'
  const { points, sets } = props.score[side]
  const base = { align: 'left', sets: false, figure: null, panel: false, pad: 24 } as const
  const corner = { width: 404, height: 54, name: 31, panel: true }
  switch (props.pose) {
    case 'corner':
      return {
        ...base,
        ...corner,
        x: 48,
        y: home ? 44 : 99,
        figure: { width: 80, value: points, side: 'right' },
        sets: true,
      }
    case 'card':
      return {
        ...base,
        x: home ? 140 : 1010,
        y: 250,
        width: 770,
        height: 164,
        name: 124,
        align: home ? 'right' : 'left',
      }
    case 'board':
      return {
        ...base,
        x: home ? 140 : 1080,
        y: 74,
        width: 700,
        height: 104,
        name: 58,
        align: home ? 'left' : 'right',
        figure: {
          width: 150,
          value: props.figure === 'sets' ? sets : points,
          side: home ? 'right' : 'left',
        },
      }
    case 'hidden':
      return { ...base, ...corner, x: -480, y: home ? 44 : 99 }
    default:
      return {
        ...base,
        x: 110,
        y: props.pose === side ? 92 : -80,
        width: 470,
        height: 52,
        name: 32,
        pad: 0,
      }
  }
}
function drawn(side: Side) {
  const place = plate(side)
  const figure = place.figure?.width ?? 0
  const room = place.width - figure - place.pad * 2 - (place.sets ? DOTS : 0)
  const text = fitText(widths[side].value, place.name, room, 106)
  const start = place.figure?.side === 'left' ? figure : 0
  const inner = place.width - figure
  const x =
    place.align === 'left'
      ? place.pad
      : place.align === 'center'
        ? (inner - text.width) / 2
        : inner - text.width - place.pad
  return {
    panel: { opacity: place.panel ? 1 : 0 },
    // The kit colour: an edge on the panel, an underline on a board.
    kit: place.panel
      ? { transform: 'none', width: `${EDGE}px`, height: `${place.height}px` }
      : {
          transform: `translateY(${place.height - 4}px)`,
          width: `${place.width}px`,
          height: '4px',
        },
    plate: {
      transform: `translate(${place.x}px, ${place.y}px)`,
      width: `${place.width}px`,
      height: `${place.height}px`,
    },
    name: {
      transform: `translateX(${start + x}px)`,
      fontSize: `${text.size}px`,
      fontStretch: `${text.stretch}%`,
    },
    figure: {
      opacity: place.figure ? 1 : 0,
      width: `${figure || 100}px`,
      transform: `translateX(${place.figure?.side === 'left' ? 0 : place.width - figure}px)`,
      fontSize: `${place.height * (place.panel ? 0.72 : 0.86)}px`,
    },
    value: place.figure?.value ?? 0,
    dots: place.sets,
  }
}
const plates = computed(() =>
  (['home', 'away'] as const).map(side => ({
    side,
    text: names[side].value,
    sets: props.score[side].sets,
    ...drawn(side),
  })),
)
</script>

<template>
  <div class="teams" :class="{ still }" :style="{ '--move': MOVE_CSS }">
    <div
      v-for="item in plates"
      :key="item.side"
      class="plate"
      :class="item.side"
      :style="item.plate"
    >
      <i class="plate__panel" :style="item.panel" /><i class="plate__kit" :style="item.kit" />
      <span class="plate__name" :style="item.name">{{ item.text }}</span>
      <span class="plate__sets" :class="{ shown: item.dots }"
        ><i v-for="n in 3" :key="n" :class="{ won: n <= item.sets }"
      /></span>
      <span class="plate__figure" :style="item.figure"
        ><Transition name="count"
          ><b :key="item.value">{{ item.value }}</b></Transition
        ></span
      >
    </div>
  </div>
</template>

<style scoped>
.plate {
  --kit: var(--home);
  position: absolute;
  top: 0;
  left: 0;
  overflow: hidden;
  border-radius: 3px;
  color: var(--chalk);
  transition:
    transform var(--move),
    width var(--move),
    height var(--move);
  will-change: transform, width, height;
}
.plate.away {
  --kit: var(--away);
}
.plate > * {
  position: absolute;
  top: 0;
  left: 0;
}
.plate__panel {
  inset: 0;
  background: linear-gradient(#22272eeb, #101317eb);
  box-shadow: inset 0 1px #ffffff24;
  transition: opacity var(--move);
}
.plate__kit {
  background: var(--kit);
  transition:
    transform var(--move),
    width var(--move),
    height var(--move);
}
.plate__name,
.plate__figure,
.plate__sets {
  height: 100%;
  display: flex;
  align-items: center;
}
.plate__name {
  font-weight: 720;
  line-height: 1;
  white-space: pre;
  transition:
    transform var(--move),
    font-size var(--move),
    font-stretch var(--move);
}
.plate__figure {
  justify-content: center;
  overflow: hidden;
  font-stretch: 92%;
  transition:
    transform var(--move),
    width var(--move),
    opacity var(--move),
    font-size var(--move);
}
.plate__figure b {
  position: absolute;
  font-weight: 760;
  line-height: 1;
}
.plate .plate__sets {
  right: 84px;
  left: auto;
  gap: 5px;
  opacity: 0;
  transition: opacity 0.2s;
}
.plate .plate__sets.shown {
  opacity: 1;
  transition-delay: 0.6s;
}
.plate__sets i {
  width: 13px;
  height: 4px;
  background: #ffffff38;
}
.plate__sets i.won {
  background: var(--chalk);
}
.count-enter-active,
.count-leave-active {
  transition:
    transform 0.45s cubic-bezier(0.3, 0, 0.1, 1),
    opacity 0.3s;
}
.count-enter-from {
  opacity: 0;
  transform: translateY(90%);
}
.count-leave-to {
  opacity: 0;
  transform: translateY(-90%);
}
.still .plate,
.still .plate span,
.still .plate i,
.still .plate b {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .plate,
  .plate span,
  .plate i,
  .plate b {
    transition: none;
  }
}
</style>
