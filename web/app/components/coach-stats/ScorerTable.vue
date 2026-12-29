<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { StageLeader } from '~/utils/stage/stageHighlights'

/** Who made the points of a team. The name opens the player, the points open the film. */
defineProps<{
  leaders: readonly StageLeader[]
  side: 'home' | 'away'
  name: string
  matchId: string
}>()
const emit = defineEmits<{ film: [playerId: string] }>()
</script>

<template>
  <div class="scorers">
    <div class="scorers__line head">
      <strong><i :style="{ background: `var(--${side})` }" />{{ name }}</strong>
      <span>殺球</span><span>攔網</span><span>發球</span><span>得分</span>
    </div>
    <div v-for="player in leaders" :key="player.id" class="scorers__line">
      <NuxtLink :to="{ path: `/matches/${matchId}/players`, query: { player: player.id } }">
        <CoachStatsShirt :number="player.jersey" :side="side" /><span>{{ player.name }}</span>
      </NuxtLink>
      <span :class="{ none: !player.spikes }">{{ player.spikes }}</span
      ><span :class="{ none: !player.blocks }">{{ player.blocks }}</span
      ><span :class="{ none: !player.aces }">{{ player.aces }}</span>
      <button
        type="button"
        :aria-label="`看 ${player.name} 得的 ${player.points} 分`"
        @click="emit('film', player.id)"
      >
        {{ player.points }}<ChevronRight :size="16" aria-hidden="true" />
      </button>
    </div>
    <p v-if="!leaders.length">還沒有得分</p>
  </div>
</template>

<style scoped>
.scorers {
  min-width: 0;
}
.scorers__line {
  min-height: 56px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(3, 40px) 64px;
  align-items: center;
  border-bottom: 1px solid var(--line);
  font-family: var(--figures);
  font-variant-numeric: tabular-nums;
}
.scorers__line > span {
  text-align: right;
}
.scorers__line > .none {
  color: var(--text-2);
  opacity: 0.6;
}
.scorers__line.head {
  min-height: 40px;
  color: var(--text-2);
  font-family: inherit;
  font-size: var(--text-sm);
}
.head > span:last-child {
  padding-right: 20px;
}
.head strong {
  display: flex;
  align-items: center;
  gap: var(--s2);
  color: var(--text);
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.head i {
  width: 4px;
  height: 18px;
}
.scorers a {
  min-width: 0;
  min-height: 55px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  color: var(--text);
  font-family: system-ui, sans-serif;
  font-size: var(--text-md);
  text-decoration: none;
}
.scorers a span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.scorers button {
  min-height: 55px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-xl);
  font-weight: var(--weight-figure);
  cursor: pointer;
}
.scorers button svg {
  color: var(--text-2);
}
.scorers :is(a, button):active {
  background: var(--surface);
}
.scorers :is(a, button):focus-visible {
  outline-offset: -2px;
}
.scorers p {
  color: var(--text-2);
}
</style>
