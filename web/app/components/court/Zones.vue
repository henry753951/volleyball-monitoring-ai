<script setup lang="ts">
import { computed } from 'vue'
import { isIn, zoneCells, zoneName, type ZoneSpot } from '~/utils/court/courtZones'

/** Half a court cut into zones: the more balls came down in one, the stronger its colour. */
const props = withDefaults(
  defineProps<{
    spots: readonly ZoneSpot[]
    /** 3 by 3 zones of three metres, or 6 by 6. */
    size?: 3 | 6
    color: string
    /** Seen by the team that hits, or by the one that defends: then the net is at the top. */
    facing?: 'hitter' | 'defender'
    dots?: boolean
    active?: string | null
    /** The zone that is talked about. */
    marked?: { row: number; column: number } | null
  }>(),
  { size: 3, facing: 'hitter', dots: true, active: null, marked: null },
)
const emit = defineEmits<{ pick: [id: string]; focus: [id: string | null] }>()
const cells = computed(() => {
  const all = zoneCells(props.spots, props.size)
  // The hitter looks over the net to the far end line; for the defender everything is turned round.
  const rows = Array.from({ length: props.size }, (_, row) =>
    all.slice(row * props.size, (row + 1) * props.size),
  )
  return props.facing === 'hitter'
    ? rows.toReversed().flat()
    : rows.flatMap(row => row.toReversed())
})
/** A ball far out lies just outside the lines, not on top of what is around the court. */
const OUTSIDE = 0.05
const percent = (value: number) => `${Math.min(1 + OUTSIDE, Math.max(-OUTSIDE, value)) * 100}%`
const place = (spot: ZoneSpot) =>
  props.facing === 'hitter'
    ? { left: percent(spot.across), top: percent(1 - spot.depth) }
    : { left: percent(1 - spot.across), top: percent(spot.depth) }
const isMarked = (cell: { row: number; column: number }) =>
  props.size === 3 && props.marked?.row === cell.row && props.marked.column === cell.column
</script>

<template>
  <div
    class="zones"
    :class="[facing, { fine: size === 6 }]"
    :style="{ '--zone': color, '--n': size }"
  >
    <div
      v-for="cell in cells"
      :key="`${cell.row}:${cell.column}`"
      class="zones__cell"
      :class="{ marked: isMarked(cell), none: !cell.count }"
      :style="{ '--weight': `${cell.count ? 14 + cell.weight * 72 : 0}%` }"
      :title="size === 3 ? `${zoneName(cell)}：${cell.count} 球` : undefined"
    >
      <template v-if="cell.count"
        ><b>{{ cell.count }}</b
        ><small v-if="size === 3">{{ Math.round(cell.share * 100) }}%</small></template
      >
    </div>
    <template v-if="dots">
      <button
        v-for="spot in spots"
        :key="spot.id"
        type="button"
        class="zones__dot"
        :class="{ won: spot.won, out: !isIn(spot), active: active === spot.id }"
        :style="place(spot)"
        tabindex="-1"
        :aria-label="spot.won ? '得分的一球' : '一球'"
        @click="emit('pick', spot.id)"
        @pointerenter="emit('focus', spot.id)"
        @pointerleave="emit('focus', null)"
      />
    </template>
    <i class="zones__net" />
  </div>
</template>

<style scoped>
.zones {
  --tone: var(--zone);
  position: relative;
  display: grid;
  aspect-ratio: 1;
  grid-template-columns: repeat(var(--n), 1fr);
  grid-template-rows: repeat(var(--n), 1fr);
  container-type: size;
  background: var(--court-floor, #1e2329);
  color: #fff;
}
/* White figures have to be readable on a white or a light kit too. */
@supports (color: oklch(from red min(l, 0.6) c h)) {
  .zones {
    --tone: oklch(from var(--zone) min(l, 0.6) c h);
  }
}
/* On its own layer: the width of a line on the box itself would follow the window. */
.zones::after {
  position: absolute;
  inset: 0;
  border: max(2px, 0.6cqw) solid #ffffffb3;
  content: '';
  pointer-events: none;
}
.zones__cell {
  display: grid;
  align-content: center;
  justify-items: center;
  border: 1px solid #ffffff26;
  background: color-mix(in srgb, var(--tone) var(--weight), #1c2128);
  font-family: 'Archivo Variable', system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
}
.zones__cell b,
.zones__cell small {
  position: relative;
  z-index: 1;
  text-shadow: 0 0 1.4cqw #0b0d10b3;
  pointer-events: none;
}
.zones__cell b {
  font-size: 11cqw;
  font-weight: 740;
  line-height: 1;
}
.fine .zones__cell b {
  font-size: 6cqw;
}
.zones__cell small {
  margin-top: 0.8cqw;
  color: #ffffffcc;
  font-size: max(12px, 4cqw);
  font-weight: 560;
  line-height: 1;
}
.zones__cell.marked {
  outline: 1.2cqw solid var(--ball);
  outline-offset: -1.6cqw;
}
.zones__net {
  position: absolute;
  z-index: 1;
  right: -5%;
  bottom: -0.9cqw;
  left: -5%;
  height: max(4px, 1.8cqw);
  background: #fff;
}
.defender .zones__net {
  top: -0.9cqw;
  bottom: auto;
}
/* Small and quiet: the zones tell the story, a dot is there to be opened. */
.zones__dot {
  position: absolute;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  margin: -10px 0 0 -10px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.zones__dot::before {
  width: 5px;
  height: 5px;
  box-sizing: border-box;
  border: 1px solid #ffffffa6;
  border-radius: 50%;
  content: '';
}
.zones__dot.won::before {
  background: #ffffffcc;
}
.zones__dot.out::before {
  opacity: 0.6;
}
.zones__dot:hover::before,
.zones__dot.active::before {
  width: 13px;
  height: 13px;
  border: 2px solid #fff;
  background: var(--ball);
  opacity: 1;
}
</style>
