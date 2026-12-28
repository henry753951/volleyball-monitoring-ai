<script setup lang="ts">
import { Box, Film, SkipForward } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageAfter } from '~/lib/stageLink'
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import { pointPlays } from '~/utils/pointPlay'
import { programmePeople } from '~/utils/rallyProgramme'
import type { RallyStory } from '~/utils/rallyStory'
import { firstPass, lookReplay, replayChoices, withReplay, type Replay } from '~/utils/scenarios'
import { afterChoices, afterFor } from '~/utils/stageAfter'

/**
 * What the audience will see of the next scene, one step after the other, always in one line. The
 * two steps that can be chosen are chosen right here.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  desk: DirectorDesk
  /** Null for a reel. */
  story: RallyStory | null
  live: boolean
  /** Why the replay will not come. */
  note?: string
}>()
const { link, look: state, setPlayback } = props.desk
const { look } = state

const kind = computed(() => (props.story ? 'rally' : 'reel'))
const replay = computed({
  get: () => (look.value.layers.on ? lookReplay(look.value, 'stage') : 'off') as string,
  set: value => state.edit(withReplay(look.value, value as Replay, 'stage')),
})
const after = computed({
  get: () => afterFor(link.cue.value.playback.after, kind.value, props.live) as string,
  set: value => setPlayback({ after: value as StageAfter }),
})
const lit = computed(() => state.changed.value.some(change => change.key === 'replay'))
/** Who stands in the middle of the replay: the hitter, and the block that answers at once. */
const people = computed(() => {
  const { story } = props
  const rally = story && props.match.rallies.find(item => item.id === story.rallyId)
  if (!rally || replay.value === 'off' || props.note) return []
  const { hits, winning } = pointPlays(props.analytics).resolve(rally)
  return programmePeople(hits, winning, id => {
    const player = props.analytics?.players.find(item => item.roster_entry_id === id)
    return player && { jersey: player.jersey_number, name: player.name }
  })
})
</script>

<template>
  <ol class="run" aria-label="等一下會播" data-own-enter>
    <li>
      <Film :size="14" aria-hidden="true" /><span>{{ story ? firstPass(look) : '精華' }}</span>
    </li>
    <li class="run__replay" :class="{ lit, idle: replay === 'off' }" :inert="!look.layers.on">
      <Box :size="14" aria-hidden="true" />
      <UiSelect v-model="replay" :options="replayChoices" aria-label="得分重播" />
      <small v-if="note && replay !== 'off'">{{ note }}</small>
      <Transition v-else name="run">
        <span v-if="people.length" :key="story?.rallyId" class="run__people">
          <template v-for="(person, at) in people" :key="at">
            <i v-if="at" aria-hidden="true">→</i>
            <span :class="person.action === '攔網' ? 'block' : 'hit'"
              >{{ person.action }}<b v-if="person.jersey">{{ person.jersey }}</b></span
            >
          </template>
        </span>
      </Transition>
    </li>
    <li>
      <SkipForward :size="14" aria-hidden="true" />
      <UiSelect v-model="after" :options="afterChoices(kind, live)" aria-label="播完後" />
    </li>
  </ol>
</template>

<style scoped>
.run {
  min-width: 0;
  display: flex;
  gap: 18px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}
.run li {
  position: relative;
  height: 32px;
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  border-radius: 8px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
  white-space: nowrap;
  transition: background-color var(--t-fast) var(--ease-out);
}
.run li:not(:last-child)::after {
  position: absolute;
  left: 100%;
  width: 18px;
  color: var(--text-2);
  content: '›';
  text-align: center;
}
.run svg {
  flex: none;
  color: var(--text-2);
}
.run li:has(button:hover) {
  background: var(--surface-2);
}
/* The step in the middle takes what is left; the line never breaks. */
.run .run__replay {
  min-width: 0;
  flex: 0 1 auto;
}
.run__replay.lit {
  animation: run-lit 2.2s var(--ease-out);
}
.run__people {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  overflow: hidden;
}
.run__people > span {
  display: inline-flex;
  flex: none;
  gap: 4px;
  padding: 0 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--hit) 24%, transparent);
}
.run__people .hit {
  --hit: var(--hit-attack);
}
.run__people .block {
  --hit: var(--hit-block);
}
.run__people i {
  color: var(--text-2);
  font-style: normal;
}
.run__people b {
  font-family: var(--figures);
}
.run small {
  color: var(--warn);
  font-size: var(--text-xs);
}
.run :deep(.ui-select__trigger) {
  width: auto;
  height: 32px;
  min-width: 0;
  min-height: 32px;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
}
.run .idle :deep(.ui-select__trigger) {
  color: var(--text-2);
}
.run-enter-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.run-enter-from {
  opacity: 0;
  transform: translateX(-8px);
}
@keyframes run-lit {
  0%,
  40% {
    background: color-mix(in srgb, var(--next) 34%, transparent);
  }
}
</style>
