<script setup lang="ts">
import { isEarned, pointRuns, storyTitle, type RallyStory } from '~/utils/rallyStory'

/**
 * How a set went, point by point: up is a point of the first team, down of the second. A long bar
 * was won, a short one was given away. Points in a row stand out by themselves.
 */
const props = defineProps<{
  stories: readonly RallyStory[]
  names: { home: string; away: string }
  current?: string | null
  /** The others step back. */
  matching?: ReadonlySet<string> | null
}>()
const emit = defineEmits<{ pick: [rallyId: string] }>()
const runs = computed(() => pointRuns(props.stories))
const label = (story: RallyStory) =>
  `第 ${story.ordinal} 球，${story.home} 比 ${story.away}，${storyTitle(story, props.names)}`

const root = useTemplateRef<HTMLElement>('root')
/** One stop for the Tab key; the arrows walk through the points. */
const stop = computed(() => props.current ?? props.stories[0]?.rallyId)
function step(event: KeyboardEvent, by: number) {
  const buttons = [...(root.value?.querySelectorAll('button') ?? [])]
  const next = buttons[buttons.indexOf(event.target as HTMLButtonElement) + by]
  next?.focus()
}
</script>

<template>
  <div class="flow">
    <p class="flow__names">
      <span>{{ names.home }}</span
      ><span>{{ names.away }}</span>
    </p>
    <div
      ref="root"
      class="flow__points"
      role="group"
      aria-label="這一局的走勢"
      @keydown.left.prevent.stop="step($event, -1)"
      @keydown.right.prevent.stop="step($event, 1)"
    >
      <button
        v-for="story in stories"
        :key="story.rallyId"
        type="button"
        :class="[
          story.side ?? 'open',
          {
            earned: isEarned(story.kind),
            current: current === story.rallyId,
            faded: matching && !matching.has(story.rallyId),
          },
        ]"
        :disabled="!story.playable"
        :tabindex="story.rallyId === stop ? 0 : -1"
        :aria-label="label(story)"
        :aria-current="current === story.rallyId || undefined"
        :title="label(story)"
        @click="emit('pick', story.rallyId)"
      >
        <i /><em v-if="runs.has(story.rallyId)">+{{ runs.get(story.rallyId) }}</em>
      </button>
    </div>
  </div>
</template>

<style scoped>
.flow {
  display: grid;
  grid-template-columns: minmax(48px, max-content) minmax(0, 1fr);
  gap: var(--s4);
}
.flow__names {
  max-width: 120px;
  display: grid;
  grid-template-rows: 1fr 1fr;
  align-items: center;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.flow__names span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.flow__points {
  position: relative;
  height: 88px;
  display: flex;
}
.flow__points::before {
  position: absolute;
  top: calc(50% - 0.5px);
  right: 0;
  left: 0;
  height: 1px;
  background: var(--line-2);
  content: '';
}
.flow button {
  --kit: var(--line-2);
  position: relative;
  max-width: 30px;
  min-width: 0;
  height: 100%;
  flex: 1;
  padding: 0;
  border: 0;
  border-radius: var(--r1);
  background: transparent;
  cursor: pointer;
}
.flow button.home {
  --kit: var(--home);
}
.flow button.away {
  --kit: var(--away);
}
.flow i {
  position: absolute;
  left: 50%;
  width: min(62%, 11px);
  height: 13px;
  border-radius: 2px 2px 0 0;
  background: var(--kit);
  opacity: 0.62;
  transform: translateX(-50%);
  transition: opacity var(--t-fast) ease-out;
}
.flow .home i {
  bottom: 50%;
}
.flow .away i {
  top: 50%;
  border-radius: 0 0 2px 2px;
}
.flow .earned i {
  height: 27px;
  opacity: 1;
}
.flow .open i {
  top: calc(50% - 3px);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  opacity: 1;
}
.flow em {
  position: absolute;
  right: 0;
  width: max-content;
  color: var(--text);
  font-family: var(--figures);
  font-size: var(--text-xs);
  font-style: normal;
  font-weight: var(--weight-figure);
  line-height: 14px;
}
.flow .home em {
  top: 0;
}
.flow .away em {
  bottom: 0;
}
.flow .faded {
  opacity: 0.22;
}
.flow button.current {
  background: #ffffff24;
}
.flow button.current i {
  opacity: 1;
}
.flow button:disabled {
  cursor: default;
}
@media (hover: hover) {
  .flow button:hover:not(:disabled, .current) {
    background: #ffffff12;
  }
}
.flow button:focus-visible {
  outline-offset: -1px;
}
</style>
