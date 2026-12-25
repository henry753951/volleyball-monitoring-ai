<script setup lang="ts">
import type { CoachMatchAnalytics } from '~/lib/coachDomain'
import { ROSTER_POSITION_OPTIONS } from '~/lib/rosterPositions'
import { EMPTY_TALLY, tallyLine, type HitTally } from '~/utils/playerBoard'

/** Players of one team: number, name, what they did, how often they touched the ball. */
defineProps<{
  players: CoachMatchAnalytics['players']
  tallies: ReadonlyMap<string, HitTally>
  selectedId?: string | null
  edge?: string
}>()
const emit = defineEmits<{ select: [id: string] }>()

function line(player: CoachMatchAnalytics['players'][number], tally: HitTally) {
  const position = ROSTER_POSITION_OPTIONS.find(
    option => option.value === player.position && option.value !== 'UNSPECIFIED',
  )?.label.replace(/（.*）/u, '')
  return [position, tallyLine(tally)].filter(Boolean).join(' · ')
}
</script>

<template>
  <div class="player-rows">
    <UiRow
      v-for="player in players"
      :key="player.roster_entry_id"
      button
      :number="player.jersey_number"
      :title="player.name"
      :sub="line(player, tallies.get(player.roster_entry_id) ?? EMPTY_TALLY)"
      :active="selectedId === player.roster_entry_id"
      :edge="selectedId === player.roster_entry_id ? edge : null"
      @click="emit('select', player.roster_entry_id)"
    >
      <template #trail
        ><b
          class="player-rows__total"
          :class="{ 'is-none': !tallies.get(player.roster_entry_id) }"
          :aria-label="`${tallies.get(player.roster_entry_id)?.total ?? 0} 次擊球`"
          >{{ tallies.get(player.roster_entry_id)?.total ?? 0 }}</b
        ></template
      >
    </UiRow>
  </div>
</template>

<style scoped>
.player-rows :deep(.ui-row) {
  min-height: 60px;
  scroll-margin: 48px 0;
  border-bottom: 1px solid var(--line);
}
.player-rows__total {
  flex: none;
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
}
.player-rows__total.is-none {
  color: var(--text-2);
  font-weight: var(--weight);
}
</style>
