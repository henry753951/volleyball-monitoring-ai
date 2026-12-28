<script setup lang="ts">
import { Box, Film, SkipForward, Trophy } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageAfter } from '~/lib/stageLink'
import { pointPlays } from '~/utils/pointPlay'
import { pointReasons } from '~/utils/pointReason'
import { rallyProgramme } from '~/utils/rallyProgramme'
import { storyHead, type RallyStory } from '~/utils/rallyStory'

/** What the rally in the preview is about, and what the audience will see of it. */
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
const how = computed(
  () => pointReasons(props.match, props.analytics).get(props.story.rallyId)?.how ?? null,
)
const team = computed(() => {
  const { side } = props.story
  return side ? (props.match.teams[side === 'home' ? 0 : 1]?.name ?? '') : ''
})
</script>

<template>
  <section class="run" aria-label="等一下會播">
    <Transition name="swap" mode="out-in">
      <div :key="story.rallyId">
        <header :class="story.side">
          <p class="run__score">
            <b>{{ story.home }}</b
            ><b>{{ story.away }}</b>
          </p>
          <div>
            <strong>{{ team }} {{ storyHead(story) }}</strong>
            <span v-if="story.player"
              ><b>{{ story.player.jersey }}</b
              >{{ story.player.name }}</span
            >
          </div>
        </header>
        <ol>
          <li
            v-for="(step, index) in steps"
            :key="step.kind"
            :class="step.kind"
            :style="{ '--i': index }"
          >
            <i><component :is="ICONS[step.kind]" :size="15" aria-hidden="true" /></i>
            <div>
              <strong>{{ step.title }}</strong>
              <template v-for="(person, at) in step.people" :key="at">
                <span v-if="at" class="run__then" aria-hidden="true">→</span>
                <span class="run__who" :class="person.action === '攔網' ? 'block' : 'hit'"
                  >{{ person.action }}<b v-if="person.jersey">{{ person.jersey }}</b></span
                >
              </template>
              <span v-if="step.kind === 'point' && how" class="run__how">{{ how }}</span>
            </div>
            <time v-if="step.seconds">{{ Math.round(step.seconds) }} 秒</time>
          </li>
        </ol>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.run {
  margin-top: 14px;
}
.run header {
  display: flex;
  align-items: center;
  gap: 12px;
}
.run__score {
  display: grid;
  grid-template-columns: repeat(2, 40px);
  gap: 3px;
  margin: 0;
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
}
.run__score b {
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text-2);
}
.run .home .run__score b:first-child {
  background: var(--home);
  color: var(--home-ink, #fff);
}
.run .away .run__score b:last-child {
  background: var(--away);
  color: var(--away-ink, #fff);
}
.run header > div {
  min-width: 0;
  display: grid;
  line-height: 1.35;
}
.run header strong {
  font-size: var(--text-base);
}
.run header span {
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.run header span b {
  margin-right: 6px;
  background: none;
  color: var(--text);
}
.run ol {
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}
.run li {
  position: relative;
  min-height: 34px;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  animation: step var(--t-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i) * 45ms);
}
/* One line runs through the marks: this comes after that. */
.run li:not(:last-child)::after {
  position: absolute;
  top: calc(50% + 13px);
  left: 12px;
  width: 2px;
  height: calc(100% - 26px);
  background: var(--line-2);
  content: '';
}
.run li > i {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--text-2);
}
.run li > div {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  font-size: var(--text-sm);
  white-space: nowrap;
}
.run li strong {
  margin-right: 4px;
  font-weight: var(--weight-strong);
}
.run li.close > i {
  background: var(--fill);
  color: var(--on-fill);
}
.run li.after,
.run__how,
.run__then,
.run time {
  color: var(--text-2);
}
.run__how {
  overflow: hidden;
  text-overflow: ellipsis;
}
.run__who {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 7px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--hit) 22%, transparent);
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
.run time {
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
}
.swap-enter-active,
.swap-leave-active {
  transition: opacity var(--t-fast) var(--ease-out);
}
.swap-enter-from,
.swap-leave-to {
  opacity: 0;
}
@keyframes step {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
@media (max-height: 700px) {
  .run ol {
    display: none;
  }
}
@media (max-height: 539px) {
  .run {
    display: none;
  }
}
</style>
