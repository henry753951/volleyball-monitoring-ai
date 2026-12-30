<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'
import type { StageScene } from '~/lib/stage/stageLink'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { DEFAULT_CUE, type StageCue } from '~/lib/stage/stageLink'
import { cueWord } from '~/utils/director/cueWord'
import { withShownScore } from '~/utils/stage/shownScore'
import { BOARD_SHORTCUTS, type DirectorBoard } from '~/utils/director/directorScenes'

/** The other pictures, as they look: a strip that fills the height that is left and slides sideways. */
const props = defineProps<{
  compact?: boolean
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  boards: readonly DirectorBoard[]
}>()
const { cueState, pick, link, next, air } = props.desk
const tall = computed(() => !props.compact)
/** The same picture, whatever team, set, player or kind of ball is chosen for it. */
const CHOICES = new Set<StageScene['kind']>([
  'zones',
  'routes',
  'speeds',
  'leaders',
  'distribution',
  'connections',
  'attackers',
])
function stateOf({ scene }: DirectorBoard) {
  return CHOICES.has(scene.kind)
    ? { next: next.value.kind === scene.kind, air: air.value?.kind === scene.kind }
    : cueState(scene)
}
const shownMatch = computed(() => withShownScore(props.match, link.cue.value.score))
const strip = useTemplateRef<HTMLElement>('strip')
/** A wheel only turns up and down; a track pad slides sideways by itself. */
function wheel(event: WheelEvent) {
  if (!strip.value || props.compact || event.deltaX || event.shiftKey || event.ctrlKey) return
  strip.value.scrollLeft += event.deltaY
  event.preventDefault()
}
/* What was chosen, also by a key, comes into sight. */
watch(
  () => props.boards.findIndex(item => stateOf(item).next),
  async index => {
    await nextTick()
    const place = strip.value
    const card = place?.children[index] as HTMLElement | undefined
    if (!place || !card || props.compact) return
    const [from, to] = [card.offsetLeft, card.offsetLeft + card.offsetWidth]
    if (from < place.scrollLeft || to > place.scrollLeft + place.clientWidth)
      place.scrollTo({
        left: from - (place.clientWidth - card.offsetWidth) / 2,
        behavior: 'smooth',
      })
  },
)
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
    <nav ref="strip" class="boards" :class="{ compact }" aria-label="其他畫面" @wheel="wheel">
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
          <StageProgram
            v-else
            :match="shownMatch"
            :analytics="analytics"
            :cue="cueOf(item)"
            still
          />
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
  min-height: 0;
}
.boards-place:has(> .boards:not(.compact)) {
  container-type: size;
}
.boards:not(.compact) {
  --look: calc(100cqh - 34px);
  position: relative;
  height: 100%;
  display: flex;
  gap: 10px;
  overflow: auto hidden;
  overscroll-behavior-x: contain;
  scroll-snap-type: x proximity;
  scrollbar-width: none;
}
.boards button {
  --mark: transparent;
  position: relative;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.boards:not(.compact) button {
  width: calc(var(--look) * 16 / 9);
  flex: none;
  padding-top: 2px;
  scroll-snap-align: start;
}
.boards__look {
  position: relative;
  height: var(--look);
  display: block;
  overflow: hidden;
  border-radius: 8px;
  background: #000;
  box-shadow: 0 0 0 1px var(--line);
  contain: strict;
  transition: box-shadow var(--t-fast) var(--ease-out);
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
  min-height: 30px;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.boards small {
  min-width: 17px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-xs);
  font-weight: var(--weight);
  text-align: center;
}
/* Green is next and red is on air, also under the pointer; the word says what a press does. */
.boards em {
  position: absolute;
  z-index: 1;
  top: 8px;
  left: 6px;
  padding: 1px 8px;
  border-radius: 5px;
  background: var(--mark);
  color: var(--ink);
  font-size: var(--text-xs);
  font-style: normal;
  font-weight: var(--weight-strong);
  opacity: 0;
  pointer-events: none;
  white-space: nowrap;
  transition: opacity var(--t-fast) var(--ease-out);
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
.boards :is(.next, .air, button:hover:not(:disabled)) .boards__look {
  box-shadow: 0 0 0 2px var(--mark);
}
.boards button:disabled {
  color: var(--text-2);
  cursor: default;
}
.boards.compact {
  display: grid;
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
</style>
