<script setup lang="ts">
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { StageReelKind } from '~/lib/stageLink'
import {
  REEL_LABELS,
  reelSeconds,
  stageReel,
  type StageLeader,
  type StageMoment,
} from '~/utils/stageHighlights'

const props = defineProps<{
  desk: DirectorDesk
  moments: readonly StageMoment[]
  leaders: { home: StageLeader[]; away: StageLeader[] } | null
}>()
const { reelSet, cueState, pick } = props.desk
const PLAYERS_PER_TEAM = 6

const reels = computed(() =>
  (Object.keys(REEL_LABELS) as StageReelKind[]).map(reel => {
    const scene = { kind: 'reel', reel, setNumber: reelSet.value, rosterEntryId: null } as const
    const picked = stageReel(props.moments, scene)
    return { scene, label: REEL_LABELS[reel], count: picked.length, seconds: reelSeconds(picked) }
  }),
)
const players = computed(() =>
  (['home', 'away'] as const).flatMap(side =>
    (props.leaders?.[side] ?? []).slice(0, PLAYERS_PER_TEAM).flatMap(player => {
      const scene = {
        kind: 'reel',
        reel: 'best',
        setNumber: reelSet.value,
        rosterEntryId: player.id,
      } as const
      const count = stageReel(props.moments, scene).length
      return count ? [{ side, player, scene, count }] : []
    }),
  ),
)
</script>

<template>
  <div class="kinds">
    <DirectorCue
      v-for="item in reels"
      :key="item.scene.reel"
      :label="item.label"
      :detail="item.count ? `${item.count} 段，約 ${item.seconds} 秒` : '還沒有'"
      :state="cueState(item.scene)"
      :disabled="!item.count"
      @click="pick(item.scene)"
    />
  </div>
  <template v-if="players.length">
    <h2>個人集錦</h2>
    <div class="players">
      <DirectorCue
        v-for="item in players"
        :key="item.player.id"
        class="solo"
        :class="item.side"
        :label="item.player.name"
        :state="cueState(item.scene)"
        @click="pick(item.scene)"
        ><b>{{ item.player.jersey }}</b
        ><strong>{{ item.player.name }}</strong
        ><span>{{ item.count }} 段</span></DirectorCue
      >
    </div>
  </template>
</template>

<style scoped>
.kinds {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-auto-rows: 72px;
  gap: var(--s2);
}
h2 {
  margin: var(--s4) 0 var(--s2);
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
}
.players {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: var(--s2);
}
.solo {
  --kit: var(--home);
  min-height: var(--tap-lg);
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s2);
  padding: 0 var(--s3);
}
.solo.away {
  --kit: var(--away);
}
.solo::before {
  position: absolute;
  top: 8px;
  bottom: 8px;
  left: 0;
  width: 3px;
  background: var(--kit);
  content: '';
}
.solo b {
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-weight: var(--weight-figure);
  text-align: center;
}
.solo strong {
  margin-top: -4px;
  padding-top: 4px;
  overflow: hidden;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.solo span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
@media (max-width: 960px) {
  .kinds {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: 60px;
  }
}
</style>
