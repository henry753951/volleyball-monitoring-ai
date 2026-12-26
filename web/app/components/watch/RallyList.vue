<script setup lang="ts">
import { AudioLines } from 'lucide-vue-next'
import { cueWord } from '~/utils/cueWord'
import type { CoachRally } from '~/lib/coachDomain'
import type { Doubt } from '~/utils/rallyReview'
import type { PointReason } from '~/utils/pointReason'
import { storyTitle, type RallyStory } from '~/utils/rallyStory'

/** The rallies of a set, one line each: the score, how the point was made and by whom. */
const props = defineProps<{
  stories: readonly RallyStory[]
  names: { home: string; away: string }
  current?: string | null
  playing?: boolean
  /** What each point is based on. */
  reasons?: ReadonlyMap<string, PointReason>
  /** For the desk: what is next and what is on air. */
  state?: (rallyId: string) => { next: boolean; air: boolean }
  /** What the system is not sure of, with the rally it is about. */
  doubts?: ReadonlyMap<string, { doubt: Doubt; rally: CoachRally }>
  nameOf?: (teamId: string) => string
}>()
const emit = defineEmits<{ pick: [rallyId: string]; answered: [] }>()
const why = (story: RallyStory) => props.reasons?.get(story.rallyId)?.short ?? ''
const what = (story: RallyStory) =>
  storyTitle(story, props.names) +
  (story.player ? ` · ${story.player.jersey} ${story.player.name}` : '')

const list = useTemplateRef<HTMLElement>('list')
/** The line of the rally that plays stays in sight; the page around it does not move. */
async function follow() {
  await nextTick()
  const box = list.value?.parentElement
  const row = list.value?.querySelector<HTMLElement>('[aria-current]')
  if (!box || !row) return
  // Not offsetTop: the lines are contained, so that would be measured from their own line.
  const [line, room] = [row.getBoundingClientRect(), box.getBoundingClientRect()]
  if (line.top < room.top || line.bottom > room.bottom)
    box.scrollTo({
      top: box.scrollTop + line.top - room.top - (room.height - line.height) / 2,
      behavior: 'smooth',
    })
}
watch([() => props.current, () => props.stories.length], follow)
onMounted(follow)
</script>

<template>
  <ol ref="list" class="rallies" :class="{ desk: state }">
    <li v-for="story in stories" :key="story.rallyId">
      <button
        type="button"
        :class="[story.side ?? 'open', state?.(story.rallyId)]"
        :disabled="!story.playable"
        :title="why(story)"
        :aria-current="current === story.rallyId || undefined"
        :aria-label="`第 ${story.ordinal} 球，${story.home} 比 ${story.away}，${what(story)}，${why(story)}`"
        @click="emit('pick', story.rallyId)"
      >
        <span class="rallies__score"
          ><b>{{ story.home }}</b
          ><b>{{ story.away }}</b></span
        >
        <span class="rallies__copy"
          ><strong>{{ what(story) }}</strong
          ><small :class="{ doubted: doubts?.has(story.rallyId) }">{{
            doubts?.get(story.rallyId)?.doubt.text || why(story) || `第 ${story.ordinal} 球`
          }}</small></span
        >
        <AudioLines
          v-if="current === story.rallyId && !state"
          class="rallies__now"
          :class="{ still: !playing }"
          :size="18"
          aria-hidden="true"
        />
        <span v-else class="rallies__more"
          ><em v-if="story.long && !state">{{ story.contacts }} 次觸球</em
          ><i v-if="state" class="rallies__word">{{ cueWord(state(story.rallyId)) }}</i
          ><template v-if="story.playable">{{ Math.round(story.seconds ?? 0) }} 秒</template
          ><template v-else>剪輯中</template></span
        >
      </button>
      <WatchDoubtAnswer
        v-if="nameOf && doubts?.get(story.rallyId)?.doubt.yes"
        :rally="doubts.get(story.rallyId)!.rally"
        :doubt="doubts.get(story.rallyId)!.doubt"
        :name-of="nameOf"
        @answered="emit('answered')"
      />
    </li>
  </ol>
</template>

<style scoped>
.rallies {
  position: relative;
  margin: 0;
  padding: 0;
  list-style: none;
}
.rallies li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  content-visibility: auto;
  contain-intrinsic-size: auto 54px;
}
.rallies button {
  --kit: transparent;
  position: relative;
  width: 100%;
  min-height: 54px;
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--t-fast) ease-out;
}
.rallies button::before {
  position: absolute;
  top: 11px;
  bottom: 11px;
  left: 0;
  width: 3px;
  background: var(--kit);
  content: '';
}
.rallies .home {
  --kit: var(--home);
}
.rallies .away {
  --kit: var(--away);
}
.rallies__score {
  display: grid;
  grid-template-columns: 1fr 1fr;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
}
.rallies__score b {
  color: var(--text-2);
  font-weight: 500;
  text-align: center;
}
.rallies .home b:first-child,
.rallies .away b:last-child {
  color: var(--text);
  font-weight: var(--weight-figure);
}
.rallies__copy {
  min-width: 0;
  display: grid;
  line-height: 1.35;
}
.rallies__copy strong,
.rallies__copy small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rallies__copy strong {
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.rallies .open strong {
  color: var(--text-2);
  font-weight: var(--weight);
}
.rallies__copy small,
.rallies__more {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.rallies__more {
  display: grid;
  justify-items: end;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}
.rallies__more em {
  color: var(--text);
  font-style: normal;
}
.rallies__now {
  color: var(--ball);
}
.rallies__now.still {
  color: var(--text-2);
}
.rallies button[aria-current]:not(.next, .air) {
  background: var(--surface-2);
}
.rallies__word {
  display: none;
  padding: 1px 8px;
  background: var(--text);
  color: var(--ink);
  font-size: var(--text-xs);
  font-style: normal;
  font-weight: var(--weight-strong);
}
.rallies .next .rallies__word {
  display: block;
  background: var(--next);
}
.rallies .air .rallies__word {
  display: block;
  background: var(--onair);
  color: #fff;
}
.rallies button:disabled {
  cursor: default;
}
.rallies.desk button {
  min-height: 42px;
  grid-template-columns: 58px minmax(0, 1fr) auto;
  padding: 0 var(--s4);
}
/* Looking for a ball, the director reads the score and what happened; the reason is a tooltip. */
.rallies.desk small {
  display: none;
}
.rallies button.next {
  background: color-mix(in srgb, var(--next) 24%, transparent);
}
.rallies button.air {
  background: color-mix(in srgb, var(--onair) 34%, transparent);
}
@media (hover: hover) {
  .rallies.desk button:hover:not(:disabled) .rallies__word {
    display: block;
  }
  .rallies button:hover:not(:disabled, [aria-current], .next, .air) {
    background: #ffffff0d;
  }
}
.rallies button:focus-visible {
  outline-offset: -2px;
}
.doubted {
  color: var(--warn);
}
</style>
