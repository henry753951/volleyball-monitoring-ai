<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CourtFloor from './CourtFloor.vue'
import UiState from './ui/State.vue'
import UiTabs from './ui/Tabs.vue'
import type { CoachPlayerActionEvent } from '~/utils/coachPlayerActions'
import { courtFloorPoint, courtFloorViewBox } from '~/utils/courtFloor'
import { hitVar } from '~/utils/hitColors'
import { isNearCourt, landingZones, ZONE_COLUMNS, ZONE_ROWS } from '~/utils/playerBoard'

export interface CoachRouteMapSideLabel {
  teamShortName: string
  teamName?: string
  tone?: 'blue' | 'red'
}
type Point = { x: number; y: number }

const props = defineProps<{
  events: CoachPlayerActionEvent[]
  label: string
  sideLabels?: { left: CoachRouteMapSideLabel; right: CoachRouteMapSideLabel }
  selectedEventId?: string | null
  /** What is shown until the reader chooses. Hundreds of routes of a team are only a tangle. */
  startWith?: 'routes' | 'landings'
}>()
const emit = defineEmits<{
  select: [event: CoachPlayerActionEvent]
  focus: [event: CoachPlayerActionEvent | null]
}>()

const MODES = [
  { value: 'routes', label: '球路' },
  { value: 'landings', label: '落點' },
] as const
const mode = ref<string>(props.startWith ?? 'routes')
watch(
  () => props.startWith,
  value => (mode.value = value ?? 'routes'),
)
/** With this many routes the lines get thinner and the marks smaller. */
const CROWDED = 24
/** With this many of several kinds, single lines cannot be followed; only the pattern shows. */
const TANGLED = 30
/** The first routes are drawn one after another, the rest together. */
const DRAWN_ONE_BY_ONE = 10

const routes = computed(() =>
  props.events.filter(event => isNearCourt(event.routeStart) && isNearCourt(event.routeEnd)),
)
const landings = computed(() => props.events.filter(event => isNearCourt(event.routeEnd)))
const zones = computed(() => landingZones(landings.value.map(event => event.routeEnd!)))
const shown = computed(() => (mode.value === 'routes' ? routes.value : landings.value))
const crowded = computed(() => shown.value.length > CROWDED)
const tangled = computed(
  () => shown.value.length > TANGLED && new Set(shown.value.map(event => event.actionKey)).size > 1,
)

const hoveredId = ref<string | null>(null)
const activeId = computed(() => hoveredId.value ?? props.selectedEventId ?? null)
/** Something is only faded when the active hit is on this court. */
const activeEvent = computed(() => shown.value.find(event => event.id === activeId.value) ?? null)
const activeText = computed(() => {
  const event = activeEvent.value
  return event
    ? `第 ${event.rallyOrdinal} 回合 · ${event.actionLabel} · ${outcomeLabel(event)}`
    : null
})
const state = (event: CoachPlayerActionEvent) => ({
  'is-active': activeEvent.value?.id === event.id,
  'is-faded': activeEvent.value !== null && activeEvent.value.id !== event.id,
})

const left = computed(() => props.sideLabels?.left ?? { teamShortName: '左側' })
const right = computed(() => props.sideLabels?.right ?? { teamShortName: '右側' })
const teamName = (side: CoachRouteMapSideLabel) => side.teamName || side.teamShortName
const kit = (side: CoachRouteMapSideLabel, fallback: string) =>
  side.tone ? `var(--${side.tone === 'red' ? 'away' : 'home'})` : fallback

function hover(event: CoachPlayerActionEvent | null) {
  if (hoveredId.value === (event?.id ?? null)) return
  hoveredId.value = event?.id ?? null
  emit('focus', event)
}

/** A slight curve keeps routes between the same two places apart. */
function curve(event: CoachPlayerActionEvent, index: number, point: (at: Point) => Point) {
  const from = point(event.routeStart!)
  const to = point(event.routeEnd!)
  const distance = Math.max(1, Math.hypot(to.x - from.x, to.y - from.y))
  const bend = Math.min(90, distance * 0.08) * (index % 2 ? -1 : 1)
  const middle = {
    x: (from.x + to.x) / 2 - ((to.y - from.y) / distance) * bend,
    y: (from.y + to.y) / 2 + ((to.x - from.x) / distance) * bend,
  }
  return `M ${from.x} ${from.y} Q ${middle.x} ${middle.y} ${to.x} ${to.y}`
}

function cross({ x, y }: Point, r: number) {
  return `M ${x - r} ${y - r} L ${x + r} ${y + r} M ${x + r} ${y - r} L ${x - r} ${y + r}`
}

function outcomeLabel(event: CoachPlayerActionEvent) {
  return event.outcome === 'won' ? '成功' : event.outcome === 'lost' ? '失敗' : '未判定'
}

/** The numbers of the zones are HTML, so they use the figures font and stay sharp. */
function zonePlace(zone: { column: number; row: number }) {
  const view = courtFloorViewBox('horizontal')
  const at = courtFloorPoint(
    { x: zone.column / ZONE_COLUMNS, y: zone.row / ZONE_ROWS },
    'horizontal',
  )
  return {
    left: `${((at.x - view.x) / view.width) * 100}%`,
    top: `${((at.y - view.y) / view.height) * 100}%`,
  }
}
</script>

<template>
  <article class="route-map surface-dark">
    <header class="route-map__header">
      <p :class="{ 'is-read': activeText }">
        {{ activeText ?? `${routes.length} 條球路 · ${landings.length} 個落點` }}
      </p>
      <UiTabs v-model="mode" :options="MODES" as="filter" aria-label="球場顯示" />
    </header>

    <div
      class="route-map__court"
      :class="{ 'is-crowded': crowded && !activeEvent, 'is-tangled': tangled && !activeEvent }"
      :data-mode="mode"
    >
      <CourtFloor
        :left-team="teamName(left)"
        :right-team="teamName(right)"
        :left-color="kit(left, 'var(--home)')"
        :right-color="kit(right, 'var(--away)')"
        :label="`${label}，${teamName(left)} 對 ${teamName(right)}`"
        draw
      >
        <template #default="{ point, px, width, height }">
          <g v-if="mode === 'routes'">
            <g
              v-for="(event, index) in routes"
              :key="event.id"
              class="route"
              :class="[`route--${event.outcome}`, state(event)]"
              :style="{
                '--hit': hitVar(event.actionKey),
                '--wait': `${Math.min(index, DRAWN_ONE_BY_ONE) * 35}ms`,
              }"
              role="button"
              tabindex="-1"
              :aria-label="`第 ${event.rallyOrdinal} 回合${event.actionLabel}，${outcomeLabel(event)}，看影片`"
              @pointerenter="hover(event)"
              @pointerleave="hover(null)"
              @pointerdown="hover(event)"
              @pointerup="hover(null)"
              @pointercancel="hover(null)"
              @click="emit('select', event)"
            >
              <path class="route__line" :d="curve(event, index, point)" pathLength="1" />
              <circle
                class="route__start"
                :cx="point(event.routeStart!).x"
                :cy="point(event.routeStart!).y"
                :r="px(crowded ? 1.6 : 2.6)"
              />
              <path
                v-if="event.outcome === 'lost'"
                class="route__end"
                :d="cross(point(event.routeEnd!), px(tangled ? 2 : crowded ? 3 : 4.5))"
              />
              <circle
                v-else
                class="route__end"
                :cx="point(event.routeEnd!).x"
                :cy="point(event.routeEnd!).y"
                :r="px(tangled ? 2 : crowded ? 3 : 5)"
              />
              <path class="route__target" :d="curve(event, index, point)" />
            </g>
          </g>
          <g v-else>
            <rect
              v-for="zone in zones"
              :key="`${zone.column}:${zone.row}`"
              class="zone"
              :x="(zone.column * width) / ZONE_COLUMNS"
              :y="(zone.row * height) / ZONE_ROWS"
              :width="width / ZONE_COLUMNS"
              :height="height / ZONE_ROWS"
              :style="{ opacity: 0.04 + zone.weight * 0.26 }"
            />
            <circle
              v-for="event in landings"
              :key="event.id"
              class="landing"
              :class="state(event)"
              role="button"
              tabindex="-1"
              :aria-label="`第 ${event.rallyOrdinal} 回合${event.actionLabel}落點，${outcomeLabel(event)}，看影片`"
              :style="{ '--hit': hitVar(event.actionKey) }"
              :cx="point(event.routeEnd!).x"
              :cy="point(event.routeEnd!).y"
              :r="px(crowded ? 3 : 4.5)"
              @pointerenter="hover(event)"
              @pointerleave="hover(null)"
              @pointerdown="hover(event)"
              @pointerup="hover(null)"
              @pointercancel="hover(null)"
              @click="emit('select', event)"
            />
          </g>
        </template>
        <template #over>
          <template v-if="mode === 'landings'">
            <b
              v-for="zone in zones"
              :key="`${zone.column}:${zone.row}`"
              class="zone-count"
              :style="zonePlace(zone)"
              >{{ zone.count }}</b
            >
          </template>
          <div v-if="!shown.length" class="route-map__empty">
            <UiState compact :title="mode === 'routes' ? '沒有球路' : '沒有落點'" />
          </div>
        </template>
      </CourtFloor>
    </div>
  </article>
</template>

<style scoped>
.route-map {
  min-width: 0;
  overflow: hidden;
  border-radius: var(--r2);
  background: var(--court-out);
}
.route-map__header {
  min-height: 60px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  padding: 5px 5px 5px var(--s4);
}
.route-map__header p {
  min-width: 0;
  overflow: hidden;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.route-map__header p.is-read {
  color: var(--text);
  font-weight: var(--weight-strong);
}
.route-map__court {
  padding-bottom: var(--s1);
}

.route,
.landing {
  outline: 0;
  cursor: pointer;
  transition: opacity var(--t-fast) var(--ease-out);
}
.route.is-faded,
.landing.is-faded {
  opacity: 0.14;
}
.route__line,
.route__target {
  fill: none;
}
/* --px is one screen pixel in drawing units; it comes from CourtFloor. */
.route__line {
  stroke: var(--hit);
  stroke-linecap: round;
  stroke-width: calc(1.75 * var(--px));
}
.route__target {
  stroke: transparent;
  stroke-width: calc(22 * var(--px));
  pointer-events: stroke;
}
.route__start {
  fill: var(--hit);
}
.route__end {
  fill: none;
  stroke: var(--hit);
  stroke-linecap: round;
  stroke-width: calc(2 * var(--px));
}
.route--won .route__end {
  fill: var(--hit);
}
.route--unknown .route__end {
  fill: var(--court-floor);
}
.route.is-active .route__line {
  stroke-width: calc(3 * var(--px));
}
.is-crowded .route__line {
  opacity: 0.6;
  stroke-width: calc(1.1 * var(--px));
}
.is-crowded .route__end {
  stroke-width: calc(1.5 * var(--px));
}
.is-tangled .route__line {
  opacity: 0.35;
  stroke-width: calc(1 * var(--px));
}
.zone {
  fill: var(--chalk);
  pointer-events: none;
}
.landing {
  fill: var(--hit);
  stroke: transparent;
  stroke-width: calc(16 * var(--px));
  pointer-events: all;
}
.zone-count {
  position: absolute;
  padding: 4px 7px;
  color: var(--chalk);
  font-family: var(--figures);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1;
  pointer-events: none;
}
.route-map__empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
}
/* Every route is drawn once, from where it was hit to where it came down. */
@media (prefers-reduced-motion: no-preference) {
  .route__line {
    animation: route-draw var(--t-slow) var(--wait) var(--ease-out) backwards;
  }
  .route__end {
    animation: route-land var(--t-fast) calc(var(--wait) + 240ms) ease-out backwards;
  }
}
@keyframes route-draw {
  from {
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
  }
  to {
    stroke-dasharray: 1;
    stroke-dashoffset: 0;
  }
}
@keyframes route-land {
  from {
    opacity: 0;
  }
}
</style>
