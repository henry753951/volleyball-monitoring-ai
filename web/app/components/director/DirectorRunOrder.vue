<script setup lang="ts">
import { Box, Film, SkipForward, Trophy } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageAfter } from '~/lib/stageLink'
import { pointPlays } from '~/utils/pointPlay'
import { pointReasons } from '~/utils/pointReason'
import { rallyProgramme } from '~/utils/rallyProgramme'
import type { RallyStory } from '~/utils/rallyStory'

/** What the audience will see of the rally in the preview, one step after the other. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  story: RallyStory
  first: string
  second: string | null
  after: StageAfter
}>()
const ICONS = { film: Film, close: Box, point: Trophy, after: SkipForward }
const rally = computed(() => props.match.rallies.find(item => item.id === props.story.rallyId))
const steps = computed(() => {
  if (!rally.value) return []
  const { hits, winning } = pointPlays(props.analytics).resolve(rally.value)
  return rallyProgramme({
    story: props.story,
    hits,
    winning,
    person: id => {
      const player = props.analytics?.players.find(item => item.roster_entry_id === id)
      return player && { jersey: player.jersey_number, name: player.name }
    },
    first: props.first,
    second: props.second,
    after: props.after,
  })
})
/** Only what happened after the hit; who hit it stands above. */
const how = computed(() =>
  pointReasons(props.match, props.analytics).get(props.story.rallyId)?.how?.split('，').at(-1),
)
</script>

<template>
  <ol :key="story.rallyId" class="run" aria-label="等一下會播">
    <li
      v-for="(step, index) in steps"
      :key="step.kind"
      :class="step.kind"
      :style="{ '--i': index }"
    >
      <component :is="ICONS[step.kind]" :size="14" aria-hidden="true" />
      <span>{{ step.title }}</span>
      <template v-for="(person, at) in step.people" :key="at">
        <span v-if="at" class="run__then" aria-hidden="true">→</span>
        <span class="run__who" :class="person.action === '攔網' ? 'block' : 'hit'"
          >{{ person.action }}<b v-if="person.jersey">{{ person.jersey }}</b></span
        >
      </template>
      <small v-if="step.kind === 'point' && how">{{ how }}</small>
      <small v-else-if="step.kind === 'film' && step.seconds"
        >{{ Math.round(step.seconds) }} 秒</small
      >
    </li>
  </ol>
</template>

<style scoped>
.run {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}
.run li {
  position: relative;
  min-height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  border-radius: 7px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
  white-space: nowrap;
  animation: step var(--t-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i) * 45ms);
}
.run li:not(:last-child)::after {
  position: absolute;
  left: 100%;
  width: 20px;
  color: var(--text-2);
  content: '›';
  text-align: center;
}
.run svg {
  flex: none;
  color: var(--text-2);
}
.run .close {
  background: var(--surface-2);
}
.run .after,
.run small,
.run__then {
  color: var(--text-2);
}
.run small {
  font-size: var(--text-xs);
}
.run__who {
  display: inline-flex;
  gap: 4px;
  padding: 0 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--hit) 24%, transparent);
}
.run__who.hit {
  --hit: var(--hit-attack);
}
.run__who.block {
  --hit: var(--hit-block);
}
.run__who b {
  font-family: var(--figures);
}
@keyframes step {
  from {
    opacity: 0;
    transform: translateX(-8px);
  }
}
</style>
