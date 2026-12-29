<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageAfter } from '~/lib/stage/stageLink'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import { pointPlays } from '~/utils/replay/pointPlay'
import { programmePeople } from '~/utils/director/rallyProgramme'
import type { RallyStory } from '~/utils/match/rallyStory'
import {
  directorViews,
  lookReplay,
  reelViews,
  replayChoices,
  withReplay,
  type Replay,
} from '~/utils/director/scenarios'
import { afterChoices, afterFor } from '~/utils/stage/stageAfter'

/**
 * What the audience will see of the next scene, one step after the other, always in one line. A
 * rally is played and then told again; a reel shows each of its points once.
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
const again = computed({
  get: () => replay.value !== 'off',
  // It comes back as it was: slow, or with the turn in 3D.
  set: on =>
    (replay.value = on ? (look.value.motion.orbitHighlight === false ? 'slow' : 'orbit') : 'off'),
})
const kinds = replayChoices.filter(choice => choice.value !== 'off')
const view = computed({
  get: () => {
    const { motion, layers } = look.value
    return (!layers.on ? 'video' : motion.view === 'split' ? 'figure' : motion.view) as string
  },
  set: value =>
    state.edit({
      ...look.value,
      motion: { ...look.value.motion, view: value as typeof look.value.motion.view },
    }),
})
const reel = computed({
  get: () => (look.value.layers.on ? (look.value.motion.reel ?? 'orbit') : 'video') as string,
  set: value =>
    state.edit({
      ...look.value,
      motion: { ...look.value.motion, reel: value as typeof look.value.motion.reel },
    }),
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
  <ol class="run" :class="{ reel: !story }" aria-label="等一下會播" data-own-enter>
    <li v-if="!story">
      <span class="run__when">每球播一次</span>
      <UiSelect
        v-model="reel"
        :options="reelViews"
        aria-label="集錦畫面"
        :inert="!look.layers.on"
      />
      <ChevronRight class="run__to" :size="14" aria-hidden="true" />
    </li>
    <li v-if="story">
      <span class="run__when">第一次</span>
      <UiSelect
        v-model="view"
        :options="directorViews"
        aria-label="第一次播放畫面"
        :inert="!look.layers.on"
      />
      <ChevronRight class="run__to" :size="14" aria-hidden="true" />
    </li>
    <li v-if="story" class="run__replay" :class="{ lit, idle: !again }" :inert="!look.layers.on">
      <span class="run__when"
        >第二次<UiSwitch v-model="again" aria-label="得分重播" title="得分重播"
      /></span>
      <div v-if="again" class="run__what">
        <UiSelect v-model="replay" :options="kinds" aria-label="怎麼重播" />
        <small v-if="note">{{ note }}</small>
        <Transition v-else name="run">
          <span v-if="people.length" :key="story?.rallyId" class="run__people">
            <span
              v-for="(person, at) in people"
              :key="at"
              :class="person.action === '攔網' ? 'block' : 'hit'"
              >{{ person.action }}<b v-if="person.jersey">{{ person.jersey }}</b></span
            >
          </span>
        </Transition>
      </div>
      <strong v-else>不重播</strong>
      <ChevronRight class="run__to" :size="14" aria-hidden="true" />
    </li>
    <li>
      <span class="run__when">播完</span>
      <UiSelect v-model="after" :options="afterChoices(kind, live)" aria-label="播完後" />
    </li>
  </ol>
</template>

<style scoped>
.run {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(82px, 1fr) minmax(0, 2.1fr) minmax(82px, 1fr);
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}
.run.reel {
  grid-template-columns: minmax(0, 2fr) minmax(82px, 1fr);
}
.run li {
  position: relative;
  min-width: 0;
  height: 58px;
  display: grid;
  align-content: center;
  gap: 3px;
  padding: 0 10px;
  border-radius: 10px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
  white-space: nowrap;
  transition: background-color var(--t-fast) var(--ease-out);
}
/* The mark between two steps sits on the gap. */
.run__to {
  position: absolute;
  z-index: 1;
  top: calc(50% - 8px);
  right: -11px;
  padding: 1px;
  border-radius: 50%;
  background: var(--bg);
  color: var(--text-2);
}
.run__when {
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--text-2);
  font-size: var(--text-xs);
}
.run__when :deep(.ui-switch) {
  --switch-w: 28px;
  --switch-h: 16px;
}
.run__when :deep(.ui-switch[data-state='checked']) {
  background: var(--next);
}
.run__when :deep(.ui-switch__thumb[data-state='checked']) {
  background: #fff;
}
.run strong {
  height: 24px;
  font-weight: var(--weight-strong);
  line-height: 24px;
}
.run .idle strong {
  color: var(--text-2);
  font-weight: var(--weight);
}
.run__replay.lit {
  animation: run-lit 2.2s var(--ease-out);
}
.run__what,
.run__people {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
}
.run__what {
  gap: 9px;
}
.run__people {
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
.run__people b {
  font-family: var(--figures);
}
.run small {
  color: var(--warn);
  font-size: var(--text-xs);
}
.run :deep(.ui-select__trigger) {
  width: 100%;
  height: 24px;
  min-width: 0;
  min-height: 24px;
  justify-content: space-between;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
}
.run__what :deep(.ui-select__trigger) {
  width: auto;
  flex: none;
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
