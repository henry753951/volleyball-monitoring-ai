<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { DEFAULT_CUE, type StageCue } from '~/lib/stageLink'
import { cueWord } from '~/utils/cueWord'
import { BOARD_SHORTCUTS, type DirectorBoard } from '~/utils/directorScenes'

/** The other pictures, as they look. On a low window only their names. */
const props = defineProps<{
  compact?: boolean
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  boards: readonly DirectorBoard[]
}>()
const { cueState, pick, link, next, air } = props.desk
const room = useMediaQuery('(min-height: 760px) and (min-width: 1280px)')
const tall = computed(() => room.value && !props.compact)
const stateOf = (item: DirectorBoard) =>
  // The same picture, whatever team or kind of ball it shows.
  item.scene.kind === 'zones'
    ? { next: next.value.kind === 'zones', air: air.value?.kind === 'zones' }
    : item.scene.kind === 'routes'
      ? { next: next.value.kind === 'routes', air: air.value?.kind === 'routes' }
      : cueState(item.scene)
/** A board has nothing to play again. */
const boardWord = (item: DirectorBoard) => {
  const state = stateOf(item)
  return state.air ? '播出中' : cueWord(state)
}
const cueOf = (item: DirectorBoard): StageCue => {
  const id = JSON.stringify(item.scene)
  return {
    ...DEFAULT_CUE,
    colors: kitsOf(props.match.id, link.cue.value.colors),
    scorebug: false,
    id,
    sceneId: id,
    scene: item.scene,
  }
}
</script>

<template>
  <div class="boards-place">
    <nav class="boards" :class="{ compact }" aria-label="其他畫面">
      <button
        v-for="(item, index) in boards"
        :key="item.label"
        type="button"
        :class="[stateOf(item), { distribution: item.scene.kind === 'distribution' }]"
        :disabled="item.empty"
        :title="item.detail"
        :aria-keyshortcuts="BOARD_SHORTCUTS[index]"
        @click="pick(stateOf(item).next ? next : item.scene)"
      >
        <span v-if="tall && !item.empty" class="boards__look" aria-hidden="true">
          <!-- The match has no picture of its own here; any of its rallies tells what it is. -->
          <StageFootage
            v-if="item.scene.kind === 'live'"
            :match="match"
            :analytics="analytics"
            still
          />
          <StageProgram v-else :match="match" :analytics="analytics" :cue="cueOf(item)" still />
        </span>
        <span v-else-if="tall" class="boards__look none">{{ item.detail }}</span>
        <em>{{ boardWord(item) }}</em>
        <strong
          ><small>{{ BOARD_SHORTCUTS[index] }}</small
          >{{ item.label }}</strong
        >
      </button>
    </nav>
  </div>
</template>

<style scoped>
.boards-place {
  min-width: 0;
  container-type: inline-size;
}
.boards {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: var(--s3);
}
.boards button {
  --mark: transparent;
  position: relative;
  min-width: 0;
  display: grid;
  gap: 4px;
  align-content: end;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.boards__look {
  position: relative;
  aspect-ratio: 16 / 9;
  display: block;
  overflow: hidden;
  background: #000;
  contain: strict;
}
.boards__look.none {
  display: grid;
  place-items: center;
  padding: var(--s2);
  background: var(--surface);
  color: var(--text-2);
  font-size: var(--text-xs);
  text-align: center;
}
.boards strong {
  min-height: 32px;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  border-top: 2px solid transparent;
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.boards small {
  color: var(--text-2);
  font-family: var(--figures);
  font-weight: var(--weight);
}
/* Green is next and red is on air, also under the pointer; the word says what a press does. */
.boards em {
  position: absolute;
  z-index: 1;
  top: 0;
  left: 0;
  padding: 1px 8px;
  white-space: nowrap;
  background: var(--mark);
  color: var(--ink);
  font-size: var(--text-xs);
  font-style: normal;
  font-weight: var(--weight-strong);
  opacity: 0;
  pointer-events: none;
}
/* The word may be wider than its picture, but not than the row. */
.boards button:last-child em {
  right: 0;
  left: auto;
}
.boards button:hover:not(:disabled) {
  --mark: var(--text);
}
.boards button.next,
.boards button.next:hover:not(:disabled) {
  --mark: var(--next);
}
.boards button.air,
.boards button.air:hover:not(:disabled) {
  --mark: var(--onair);
}
.boards .air em {
  color: #fff;
}
.boards .next em,
.boards .air em,
.boards button:hover:not(:disabled) em,
.boards button:focus-visible em {
  opacity: 1;
}
.boards__look {
  outline: 2px solid var(--mark);
}
.boards strong {
  border-color: var(--mark);
}
@media (min-height: 760px) {
  .boards strong {
    border-color: transparent;
  }
}
/* On a low window the names stand alone, so the word stands above them. */
@media (max-height: 759px) {
  .boards:not(.compact) {
    padding-top: 20px;
  }
  .boards em {
    top: -20px;
  }
}
@media (max-width: 1180px) {
  .boards {
    gap: var(--s2);
  }
  .boards em {
    padding: 1px 2px;
  }
  .boards strong {
    gap: 4px;
  }
}
.boards button:disabled {
  color: var(--text-2);
  cursor: default;
}
.boards.compact {
  grid-auto-flow: row;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  padding: 14px var(--side);
}
.boards.compact button {
  border: 1px solid var(--line);
  background: var(--surface);
  min-height: 62px;
  border-radius: 12px;
  align-content: center;
  justify-content: center;
  text-align: center;
}
.boards.compact strong {
  font-size: var(--text-base);
  border: 0;
  justify-content: center;
}
.boards.compact small,
.boards.compact em {
  display: none;
}
.boards.compact button.next,
.boards.compact button.air {
  border-color: var(--mark);
  color: var(--mark);
}
.boards.compact button.next:after,
.boards.compact button.air:after {
  content: '下一個';
  font-size: var(--text-xs);
}
.boards.compact button.air:after {
  content: '目前畫面';
}
@media (max-width: 1510px) {
  .boards:not(.compact) {
    gap: 6px;
  }
  .boards:not(.compact) strong {
    font-size: var(--text-sm);
    justify-content: center;
  }
  .boards:not(.compact) small {
    display: none;
  }
}
/* A narrow place, also while the details of the look are open: two rows of names. */
@container (max-width: 927px) {
  .boards:not(.compact) {
    padding-top: 0;
  }
  .boards:not(.compact) small {
    display: none;
  }
  .boards:not(.compact) {
    grid-auto-flow: row;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 4px;
  }
  .boards:not(.compact) strong {
    justify-content: center;
    border: 1px solid var(--mark);
    background: var(--surface);
    border-radius: var(--r2);
    min-height: 34px;
  }
  .boards:not(.compact) em {
    display: none;
  }
  .boards:not(.compact) :is(.next, .air) strong {
    color: var(--mark);
  }
  .boards:not(.compact) .boards__look {
    display: none;
  }
}
</style>
