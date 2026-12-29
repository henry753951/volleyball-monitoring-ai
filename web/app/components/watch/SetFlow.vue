<script setup lang="ts">
import { rallyName } from '~/utils/match/rallyName'
import { setLead, storyTitle, type RallyStory } from '~/utils/match/rallyStory'

/**
 * How a set went: whose colour is on top leads, and the higher it stands the larger the lead. Every
 * column is one rally and plays it.
 */
const props = defineProps<{
  stories: readonly RallyStory[]
  names: { home: string; away: string }
  current?: string | null
  /** The others step back. */
  matching?: ReadonlySet<string> | null
}>()
const emit = defineEmits<{ pick: [rallyId: string] }>()
const flow = computed(() => setLead(props.stories))
const leads = (index: number) => {
  const lead = flow.value.steps[index]?.lead ?? 0
  return lead > 0 ? 'home' : lead < 0 ? 'away' : 'open'
}
const by = (index: number) => Math.abs(flow.value.steps[index]?.lead ?? 0) / flow.value.scale
const across = (at: number) =>
  Math.min(86, Math.max(14, ((at + 0.5) / Math.max(1, props.stories.length)) * 100))
/** Where the drawing leaves room for the words: over or under the middle, or nowhere. */
const HALF_WORDS = 0.13
const MOST_UNDER_WORDS = 0.6
const words = computed(() => {
  const { run } = flow.value
  if (!run) return null
  const count = Math.max(1, props.stories.length)
  const middle = across((run.from + run.to) / 2) / 100
  const reach = (side: 'home' | 'away') =>
    props.stories.reduce((most, _, index) => {
      const near = Math.abs((index + 0.5) / count - middle) <= HALF_WORDS + 0.5 / count
      return near && leads(index) === side ? Math.max(most, by(index)) : most
    }, 0)
  const above = reach('home')
  const below = reach('away')
  if (Math.min(above, below) > MOST_UNDER_WORDS) return null
  return above < below || (above === below && run.side === 'away') ? 'above' : 'below'
})
const label = (story: RallyStory) =>
  `${rallyName(story.ordinal)}，${story.home} 比 ${story.away}，${storyTitle(story, props.names)}`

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
        v-for="(story, index) in stories"
        :key="story.rallyId"
        type="button"
        :class="[
          leads(index),
          {
            current: current === story.rallyId,
            faded: matching && !matching.has(story.rallyId),
          },
        ]"
        :style="{ '--by': by(index) }"
        :disabled="!story.playable"
        :tabindex="story.rallyId === stop ? 0 : -1"
        :aria-label="label(story)"
        :aria-current="current === story.rallyId || undefined"
        :title="label(story)"
        @click="emit('pick', story.rallyId)"
      >
        <i />
      </button>
      <p
        v-if="flow.run && words"
        class="flow__run"
        :class="words"
        :style="{ left: `${across((flow.run.from + flow.run.to) / 2)}%` }"
      >
        {{ names[flow.run.side] }} 連得 {{ flow.run.points }} 分
      </p>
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
/* Without gaps, so the points become one shape. */
.flow i {
  position: absolute;
  right: -0.5px;
  left: 0;
  height: max(2px, calc(var(--by) * 40px));
  background: var(--kit);
  opacity: 0.85;
  transition: opacity var(--t-fast) ease-out;
}
.flow .home i {
  bottom: 50%;
}
.flow .away i {
  top: 50%;
}
.flow .open i {
  top: calc(50% - 1px);
}
.flow__run {
  position: absolute;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-xs);
  line-height: 14px;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}
.flow__run.above {
  top: 0;
}
.flow__run.below {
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
