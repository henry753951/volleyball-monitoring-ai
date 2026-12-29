<script setup lang="ts">
import { ChevronDown, ChevronUp } from 'lucide-vue-next'
import {
  busiestZone,
  ENOUGH_BALLS,
  isIn,
  zoneCells,
  zoneName,
  type ZoneSpot,
} from '~/utils/court/courtZones'
import { OUTSIDE, zoneKey } from '~/utils/scout/scoutReport'

export interface LandingView {
  value: string
  label: string
  spots: readonly ZoneSpot[]
  /** `defender`: the balls of the other team, seen by the one who has to play them. */
  facing: 'hitter' | 'defender'
}
/** The half of the court where the balls came down, in nine zones. A zone opens its balls. */
const props = defineProps<{
  views: readonly LandingView[]
  hitter: { name: string; side: 'home' | 'away' }
  defender: { name: string; side: 'home' | 'away' }
}>()
const emit = defineEmits<{ pick: [view: string, zone: string] }>()
const chosen = ref('')
const view = computed(
  () => props.views.find(item => item.value === chosen.value) ?? props.views[0] ?? null,
)
const tab = computed({
  get: () => view.value?.value ?? '',
  set: value => (chosen.value = value),
})
const turned = computed(() => view.value?.facing === 'defender')
/** Who hits and whose court this is; for the lost points it is the other way round. */
const from = computed(() => (turned.value ? props.defender : props.hitter))
const into = computed(() => (turned.value ? props.hitter : props.defender))
const spots = computed(() => view.value?.spots ?? [])
const inside = computed(() => spots.value.filter(isIn).length)
const cells = computed(() => {
  const all = zoneCells(spots.value, 3)
  const rows = [0, 1, 2].map(row => all.slice(row * 3, row * 3 + 3))
  // The hitter looks over the net to the far end line; for the defender everything is turned round.
  return turned.value ? rows.flatMap(row => row.toReversed()) : rows.toReversed().flat()
})
const top = computed(() => busiestZone(spots.value))
const line = computed(() =>
  top.value
    ? `${inside.value} 球裡有 ${top.value.count} 球落在${zoneName(top.value)}`
    : inside.value < ENOUGH_BALLS
      ? `${spots.value.length} 球`
      : `${inside.value} 球，落點很分散`,
)
const isTop = (cell: { row: number; column: number }) =>
  top.value?.row === cell.row && top.value.column === cell.column
</script>

<template>
  <section v-if="view" class="landing" :class="[from.side, { turned }]">
    <header>
      <div>
        <h3>{{ turned ? '在哪裡丟分' : '打到哪裡' }}</h3>
        <p>{{ line }}</p>
      </div>
      <UiTabs
        v-if="views.length > 1"
        v-model="tab"
        as="filter"
        :options="views"
        aria-label="哪些球"
      />
    </header>
    <div class="landing__half">
      <p class="landing__into">{{ into.name }} 的場地</p>
      <div class="landing__zones">
        <button
          v-for="(cell, index) in cells"
          :key="index"
          type="button"
          :disabled="!cell.count"
          :class="{ top: isTop(cell) }"
          :style="{ '--weight': `${cell.count ? 18 + cell.weight * 68 : 0}%` }"
          :aria-label="`${zoneName(cell)}，${cell.count} 球，得 ${cell.won} 分`"
          @click="emit('pick', view.value, zoneKey(cell))"
        >
          <template v-if="cell.count"
            ><b>{{ cell.count }}</b
            ><small v-if="cell.won && !turned">得 {{ cell.won }} 分</small></template
          >
        </button>
      </div>
      <p class="landing__from">
        <component :is="turned ? ChevronDown : ChevronUp" :size="18" aria-hidden="true" />{{
          from.name
        }}
      </p>
      <button
        v-if="spots.length > inside"
        type="button"
        class="landing__out"
        @click="emit('pick', view.value, OUTSIDE)"
      >
        <b>{{ spots.length - inside }}</b
        >出界
      </button>
    </div>
  </section>
</template>

<style scoped>
.landing {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  container-type: inline-size;
  min-width: 0;
}
.landing.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.landing header {
  min-height: 50px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin-bottom: var(--s3);
}
.landing h3 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  line-height: 1.35;
}
.landing header p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.landing__half {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: var(--s3);
  padding: var(--s2) var(--s4) var(--s3);
  border-radius: var(--r2);
  background: var(--court-out);
}
.landing__half > p {
  display: flex;
  grid-column: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
  line-height: 28px;
}
.landing__half .landing__from {
  border-radius: 0 0 var(--r2) var(--r2);
  background: color-mix(in srgb, var(--kit) 30%, var(--court-floor));
  color: var(--text);
  font-weight: var(--weight-strong);
  line-height: 36px;
}
/* The net is the thick line between the hitter and the other half. */
.landing__zones {
  --tone: var(--kit);
  aspect-ratio: 1.42;
  display: grid;
  grid-column: 1;
  grid-template-rows: repeat(3, 1fr);
  grid-template-columns: repeat(3, 1fr);
  border: 2px solid var(--court-line);
  border-bottom: 5px solid var(--court-net);
  background: var(--court-floor);
}
@supports (color: oklch(from red min(l, 0.6) c h)) {
  .landing__zones {
    --tone: oklch(from var(--kit) min(l, 0.6) c h);
  }
}
.turned .landing__zones {
  grid-row: 2;
  border-top: 5px solid var(--court-net);
  border-bottom: 2px solid var(--court-line);
}
.turned .landing__half .landing__from {
  grid-row: 1;
  border-radius: var(--r2) var(--r2) 0 0;
}
.turned .landing__into {
  grid-row: 3;
}
.landing__zones button {
  position: relative;
  min-width: 0;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 2px;
  padding: 0;
  border: 0;
  box-shadow: inset 0 0 0 0.5px #ffffff2e;
  background: color-mix(in srgb, var(--tone) var(--weight), var(--court-floor));
  color: #fff;
  font: inherit;
  cursor: pointer;
  transition: background-color var(--t-slow) var(--ease-out);
}
.landing__zones button:disabled {
  cursor: default;
}
.landing__zones button.top {
  box-shadow: inset 0 0 0 3px #fff;
}
.landing__zones button:not(:disabled):active {
  filter: brightness(1.25);
}
.landing__zones b {
  font-family: var(--figures);
  font-size: var(--text-2xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1;
}
.landing__zones small {
  font-size: var(--text-xs);
  white-space: nowrap;
}
.landing__out {
  min-width: var(--tap-lg);
  min-height: 64px;
  display: grid;
  grid-row: 2;
  grid-column: 2;
  align-self: start;
  align-content: center;
  justify-items: center;
  gap: 2px;
  padding: 0 var(--s2);
  border: 1px dashed var(--line-2);
  border-radius: var(--r2);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-xs);
  cursor: pointer;
}
.landing__out b {
  color: var(--text);
  font-family: var(--figures);
  font-size: var(--text-xl);
  line-height: 1;
}
.landing__out:active {
  background: var(--surface-2);
}
.landing button:focus-visible {
  z-index: 1;
  outline-offset: -3px;
}
</style>
