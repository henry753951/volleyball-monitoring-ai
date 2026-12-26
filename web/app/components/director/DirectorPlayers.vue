<script setup lang="ts">
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { sameScene, type StageScene } from '~/lib/stageLink'
import { ENOUGH_BALLS, isIn, sceneSpots } from '~/utils/courtZones'
import { cueWord } from '~/utils/cueWord'
import { stageReel, type StageMoment } from '~/utils/stageHighlights'
import { stagePlayer, stageTeams } from '~/utils/stagePresentation'

/** The players of both teams with what can be shown of each. Without anything they are left out. */
const props = defineProps<{
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  moments: readonly StageMoment[]
}>()
const { link, cueState, pick, setColor } = props.desk
const colors = computed(() => kitsOf(props.match.id, link.cue.value.colors))
const squads = computed(() => {
  const teams = stageTeams(props.match)
  if (!teams) return []
  return (['home', 'away'] as const).map(side => {
    const players = props.analytics.players
      .filter(player => player.team_id === teams[side].id)
      .flatMap(player => stagePlayer(props.analytics, player.roster_entry_id) ?? [])
      .map(player => {
        const reel = {
          kind: 'reel',
          reel: 'best',
          setNumber: null,
          rosterEntryId: player.id,
        } as const
        const zones = { kind: 'zones', side, rosterEntryId: player.id, show: 'attack' } as const
        const clips = stageReel(props.moments, reel).length
        const spots = sceneSpots(props.analytics, teams, zones).filter(isIn).length
        const scenes: { label: string; scene: StageScene }[] = [
          { label: '介紹', scene: { kind: 'player', rosterEntryId: player.id } },
          ...(clips ? [{ label: `集錦 ${clips}`, scene: reel }] : []),
          ...(spots >= ENOUGH_BALLS ? [{ label: '落點', scene: zones }] : []),
          ...(player.spikes + player.serves > 2
            ? [
                {
                  label: '球路',
                  scene: { kind: 'routes', side, rosterEntryId: player.id, show: 'all' } as const,
                },
              ]
            : []),
        ]
        return { player, clips, scenes }
      })
      .toSorted((left, right) => right.clips - left.clips || right.player.total - left.player.total)
    return {
      side,
      team: teams[side],
      players: players.filter(item => item.player.total),
      quiet: players.filter(item => !item.player.total).length,
    }
  })
})
function recolor(side: 'home' | 'away', input: HTMLInputElement) {
  setColor(side, input.value)
  // The keys belong to the desk again.
  input.blur()
}
/** One word for a player: of the button under the mouse, else of what is next or on air. */
const over = shallowRef<StageScene | null>(null)
const enter = (event: PointerEvent, scene: StageScene) =>
  (over.value = event.pointerType === 'mouse' ? scene : null)
function wordOf(scenes: readonly { scene: StageScene }[]) {
  const states = scenes.map(({ scene }) => ({
    ...cueState(scene),
    plays: scene.kind === 'reel',
    over: over.value !== null && sameScene(scene, over.value),
  }))
  const state =
    states.find(item => item.over) ??
    states.find(item => item.next) ??
    states.find(item => item.air)
  if (!state) return null
  // Only a reel can be played again; a board just stands there.
  const word = state.air && !state.plays ? '播出中' : cueWord(state)
  return { word, next: state.next, air: state.air }
}
</script>

<template>
  <div class="players">
    <section v-for="squad in squads" :key="squad.team.id">
      <h3>
        <label title="改隊色"
          ><input
            type="color"
            :value="colors[squad.side]"
            :aria-label="`${squad.team.name} 隊色`"
            @change="recolor(squad.side, $event.target as HTMLInputElement)" /></label
        >{{ squad.team.name }}
      </h3>
      <div v-for="item in squad.players" :key="item.player.id" class="players__row">
        <b>{{ item.player.jersey }}</b>
        <strong>{{ item.player.name }}</strong>
        <template v-for="cue in [wordOf(item.scenes)]" :key="item.player.id"
          ><i v-if="cue" :class="{ next: cue.next, air: cue.air }">{{ cue.word }}</i></template
        >
        <span>
          <button
            v-for="show in item.scenes"
            :key="show.label"
            type="button"
            :class="cueState(show.scene)"
            @click="pick(show.scene)"
            @pointerenter="enter($event, show.scene)"
            @pointerleave="over = null"
          >
            {{ show.label }}
          </button>
        </span>
      </div>
      <p v-if="squad.quiet">另外 {{ squad.quiet }} 位還沒有認出擊球</p>
    </section>
  </div>
</template>

<style scoped>
.players h3 {
  position: sticky;
  z-index: 1;
  top: 0;
  height: 40px;
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0;
  background: var(--bg);
  font-size: var(--text-md);
}
.players input {
  width: 18px;
  height: 18px;
  display: block;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.players input::-webkit-color-swatch-wrapper {
  padding: 0;
}
.players input::-webkit-color-swatch {
  border: 0;
}
.players__row {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px var(--s3);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line);
}
.players__row b {
  font-family: var(--figures);
  font-size: var(--text-lg);
  text-align: right;
}
.players__row strong {
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
  overflow-wrap: anywhere;
}
.players__row i {
  padding: 1px 8px;
  background: var(--text);
  color: var(--ink);
  font-size: var(--text-xs);
  font-style: normal;
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.players__row i.next {
  background: var(--next);
}
.players__row i.air {
  background: var(--onair);
  color: #fff;
}
.players__row span {
  display: flex;
  grid-column: 2 / -1;
  gap: var(--s4);
}
.players button {
  min-height: 32px;
  padding: 0;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-sm);
  cursor: pointer;
}
.players button:hover {
  color: var(--text);
}
.players button.next {
  border-color: var(--next);
  color: var(--text);
}
.players button.air {
  border-color: var(--onair);
  color: var(--text);
}
.players p {
  margin: 0;
  padding: var(--s2) 0 var(--s4) 40px;
  color: var(--text-2);
  font-size: var(--text-sm);
}
</style>
