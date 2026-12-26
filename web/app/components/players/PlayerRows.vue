<script setup lang="ts">
import type { CoachMatchAnalytics } from '~/lib/coachDomain'
import { hitVar } from '~/utils/hitColors'
import { hitKindOrder, tallyLine, type HitTally } from '~/utils/playerBoard'

/** Players of one team: number, name, a bar of what they did, and their points. */
const props = defineProps<{
  players: CoachMatchAnalytics['players']
  tallies: ReadonlyMap<string, HitTally>
  points: ReadonlyMap<string, number>
  selectedId?: string | null
}>()
const emit = defineEmits<{ select: [id: string] }>()
type Player = CoachMatchAnalytics['players'][number]
const active = computed(() =>
  props.players.filter(player => props.tallies.has(player.roster_entry_id)),
)
/** Nobody has to scroll past players without a single hit. */
const quiet = computed(() =>
  props.players.filter(player => !props.tallies.has(player.roster_entry_id)),
)
const all = ref(false)
const rows = computed(() => [
  ...active.value,
  ...(all.value
    ? quiet.value
    : quiet.value.filter(item => item.roster_entry_id === props.selectedId)),
])
/** Everybody is measured against the busiest player of the team. */
const most = computed(() =>
  Math.max(1, ...active.value.map(player => props.tallies.get(player.roster_entry_id)!.total)),
)
const parts = (player: Player) =>
  Object.entries(props.tallies.get(player.roster_entry_id)?.counts ?? {})
    .toSorted(([left], [right]) => hitKindOrder(left) - hitKindOrder(right))
    .map(([key, count]) => ({ key, width: `${(count / most.value) * 100}%` }))
</script>

<template>
  <div class="rows">
    <button
      v-for="player in rows"
      :key="player.roster_entry_id"
      type="button"
      :class="{ 'is-active': selectedId === player.roster_entry_id }"
      :aria-pressed="selectedId === player.roster_entry_id"
      @click="emit('select', player.roster_entry_id)"
    >
      <b>{{ player.jersey_number }}</b>
      <span
        ><strong>{{ player.name }}</strong
        ><i
          class="rows__bar"
          :title="
            tallies.has(player.roster_entry_id)
              ? tallyLine(tallies.get(player.roster_entry_id)!)
              : ''
          "
          ><u
            v-for="part in parts(player)"
            :key="part.key"
            :style="{ width: part.width, background: hitVar(part.key) }" /></i
      ></span>
      <em :class="{ none: !points.get(player.roster_entry_id) }">{{
        points.get(player.roster_entry_id) ?? 0
      }}</em>
    </button>
    <button v-if="quiet.length && !all" type="button" class="rows__quiet" @click="all = true">
      另外 {{ quiet.length }} 位還沒有認出擊球
    </button>
  </div>
</template>

<style scoped>
.rows button {
  width: 100%;
  min-height: 52px;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4);
  scroll-margin: 48px 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.rows b,
.rows em {
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-style: normal;
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
}
.rows b {
  color: var(--text-2);
  text-align: right;
}
.rows span {
  min-width: 0;
  display: grid;
  gap: 6px;
}
.rows strong {
  overflow: hidden;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rows__bar {
  height: 4px;
  display: flex;
  gap: 1px;
}
.rows__bar u {
  height: 100%;
}
.rows em {
  font-size: var(--text-xl);
}
.rows em.none {
  color: var(--text-2);
  font-weight: var(--weight);
}
.rows .is-active {
  background: var(--surface-2);
}
.rows .is-active b {
  color: var(--text);
}
.rows .rows__quiet {
  min-height: var(--tap);
  display: block;
  color: var(--text-2);
  font-size: var(--text-sm);
}
@media (hover: hover) {
  .rows button:hover:not(.is-active) {
    background: #ffffff0d;
  }
}
.rows button:focus-visible {
  outline-offset: -2px;
}
</style>
