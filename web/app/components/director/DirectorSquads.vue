<script setup lang="ts">
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { stagePlayer, stageTeams } from '~/utils/stagePresentation'

const props = defineProps<{
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
}>()
const { link, cueState, pick, setColor } = props.desk

const squads = computed(() => {
  const teams = stageTeams(props.match)
  if (!teams) return []
  return (['home', 'away'] as const).map(side => ({
    side,
    team: teams[side],
    players: props.analytics.players
      .filter(player => player.team_id === teams[side].id)
      .flatMap(player => stagePlayer(props.analytics, player.roster_entry_id) ?? [])
      .toSorted((left, right) => Number(left.jersey) - Number(right.jersey)),
  }))
})
</script>

<template>
  <div class="squads">
    <section v-for="squad in squads" :key="squad.team.id" :class="squad.side">
      <header>
        <label
          ><input
            type="color"
            :value="link.cue.value.colors[squad.side]"
            :aria-label="`${squad.team.name} 隊色`"
            @change="setColor(squad.side, ($event.target as HTMLInputElement).value)"
          />
          <h2>{{ squad.team.name }}</h2>
          <small>改隊色</small></label
        >
      </header>
      <div>
        <DirectorCue
          v-for="item in squad.players"
          :key="item.id"
          class="jersey"
          :class="{ idle: !item.total }"
          :label="item.name"
          :aria-label="`${item.jersey} ${item.name}`"
          :state="cueState({ kind: 'player', rosterEntryId: item.id })"
          @click="pick({ kind: 'player', rosterEntryId: item.id })"
          ><b>{{ item.jersey }}</b
          ><span>{{ item.name }}</span></DirectorCue
        >
      </div>
      <p v-if="!squad.players.length">名單裡還沒有球員，到控制台編輯場次加入。</p>
    </section>
  </div>
</template>

<style scoped>
.squads {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s5);
}
.squads section {
  --kit: var(--home);
  min-width: 0;
}
.squads section.away {
  --kit: var(--away);
}
header {
  margin-top: calc(var(--s2) * -1);
}
header label {
  width: fit-content;
  max-width: 100%;
  min-height: var(--tap);
  display: flex;
  align-items: center;
  gap: var(--s2);
  cursor: pointer;
}
header input {
  width: 22px;
  height: 22px;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
header input::-webkit-color-swatch-wrapper {
  padding: 0;
}
header input::-webkit-color-swatch {
  border: 2px solid var(--line-2);
  border-radius: 50%;
}
h2 {
  margin: 0;
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
header small {
  flex: none;
  color: var(--text-2);
  font-size: var(--text-xs);
}
.squads section > p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.squads section > div {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(68px, 1fr));
  gap: var(--s1);
}
.jersey {
  height: 62px;
  align-items: center;
  gap: 2px;
  padding: 3px var(--s1) 0;
}
.jersey::before {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 3px;
  background: var(--kit);
  content: '';
}
/* No figures yet: it can be shown, but there is little to see. */
.jersey.idle:not(.next, .air) {
  opacity: 0.55;
}
.jersey b {
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-weight: var(--weight-figure);
  line-height: 1;
}
.jersey span {
  margin-top: -4px;
  padding-top: 4px;
  max-width: 100%;
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-xs);
  line-height: 1.6;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
