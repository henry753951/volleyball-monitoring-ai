<script setup lang="ts">
import type { CoachMatchState } from '~/lib/coachDomain'
import { stageSheets } from '~/utils/stageHighlights'

/** The lead over one set. The net lies across the screen and is the level score. */
const props = defineProps<{ match: CoachMatchState['match']; setNumber: number | null }>()
const id = useId()
const LEFT = 150
const RIGHT = 1760
const NET_Y = 640
const TALLEST = 300
const WORTH_A_LABEL = 3

const sheet = computed(() => {
  const sheets = stageSheets(props.match)
  return sheets.find(item => item.setNumber === props.setNumber) ?? sheets.at(-1) ?? null
})
const drawn = computed(() => {
  const points = sheet.value?.points ?? []
  const leads = points.map(point => point.home - point.away)
  const most = Math.max(4, ...leads.map(Math.abs))
  const step = (RIGHT - LEFT) / Math.max(1, points.length)
  const y = (lead: number) => NET_Y - (lead / most) * TALLEST
  let line = `M${LEFT} ${NET_Y}`
  const dots = points.map((point, index) => {
    const x = LEFT + (index + 1) * step
    line += `L${x} ${y(leads[index]!)}`
    return { id: point.rallyId, x, y: y(leads[index]!), lead: leads[index]! }
  })
  const peak = (sign: 1 | -1) =>
    dots.reduce<(typeof dots)[number] | null>(
      (best, dot) => (dot.lead * sign > Math.max(0, (best?.lead ?? 0) * sign) ? dot : best),
      null,
    )
  return {
    line,
    dots,
    area: dots.length ? `${line}L${dots.at(-1)!.x} ${NET_Y}Z` : '',
    peaks: [peak(1), peak(-1)].flatMap(dot =>
      dot && Math.abs(dot.lead) >= WORTH_A_LABEL ? [dot] : [],
    ),
    end: dots.at(-1) ?? null,
  }
})
</script>

<template>
  <div class="flow">
    <p>第 {{ sheet?.setNumber ?? 1 }} 局走勢</p>
    <svg viewBox="0 0 1920 1080" aria-hidden="true">
      <defs>
        <clipPath :id="`${id}-home`"><rect width="1920" :height="NET_Y" /></clipPath>
        <clipPath :id="`${id}-away`"><rect :y="NET_Y" width="1920" height="540" /></clipPath>
        <clipPath :id="`${id}-in`"><rect class="along" width="1920" height="1080" /></clipPath>
        <linearGradient
          v-for="side in ['home', 'away'] as const"
          :id="`${id}-${side}-fill`"
          :key="side"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          :y1="side === 'home' ? NET_Y - TALLEST : NET_Y + TALLEST"
          :y2="NET_Y"
        >
          <stop :class="side" stop-opacity="0.6" />
          <stop :class="side" offset="1" stop-opacity="0.05" />
        </linearGradient>
      </defs>
      <path class="level" :d="`M${LEFT} ${NET_Y}H${RIGHT}`" />
      <g :clip-path="`url(#${id}-in)`">
        <g
          v-for="side in ['home', 'away'] as const"
          :key="side"
          :clip-path="`url(#${id}-${side})`"
          :class="side"
        >
          <path :d="drawn.area" :fill="`url(#${id}-${side}-fill)`" />
          <path class="line" :d="drawn.line" />
        </g>
        <text
          v-for="dot in drawn.peaks"
          :key="dot.id"
          :x="dot.x"
          :y="dot.y + (dot.lead > 0 ? -22 : 50)"
        >
          +{{ Math.abs(dot.lead) }}
        </text>
      </g>
      <circle v-if="drawn.end" class="end" :cx="drawn.end.x" :cy="drawn.end.y" r="11" />
    </svg>
  </div>
</template>

<style scoped>
.flow,
.flow svg {
  position: absolute;
  inset: 0;
}
.flow p {
  position: absolute;
  top: 74px;
  right: 0;
  left: 0;
  margin: 0;
  color: var(--mist);
  font-size: 30px;
  font-weight: 500;
  line-height: 104px;
  text-align: center;
  animation: show 0.5s 0.4s both;
}
.home {
  --kit: var(--home);
}
.away {
  --kit: var(--away);
}
stop {
  stop-color: var(--kit);
}
.level {
  stroke: #ffffff59;
  stroke-width: 2;
}
.line {
  fill: none;
  stroke: var(--kit);
  stroke-linejoin: round;
  stroke-width: 5;
}
.flow text {
  fill: var(--chalk);
  font-size: 36px;
  font-weight: 650;
  text-anchor: middle;
}
.along {
  transform-origin: 0 0;
  animation: along 1.5s 0.5s cubic-bezier(0.5, 0, 0.2, 1) both;
}
.end {
  fill: var(--chalk);
  animation: show 0.3s 1.9s both;
}
@keyframes along {
  from {
    transform: scaleX(0);
  }
}
@keyframes show {
  from {
    opacity: 0;
  }
}
</style>
