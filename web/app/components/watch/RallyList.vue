<script setup lang="ts">
import { AudioLines, Play, Star } from 'lucide-vue-next'
import { aboutSeconds, useWorkClock } from '~/composables/coach/useWorkClock'
import { cueWord } from '~/utils/director/cueWord'
import { STAR_WHY } from '~/utils/director/lookWhy'
import type { CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import type { Doubt } from '~/utils/annotate/rallyReview'
import type { PointReason } from '~/utils/replay/pointReason'
import { shortName } from '~/utils/stage/stageText'
import { storyHead, storyTitle, workNote, type RallyStory } from '~/utils/match/rallyStory'

/** The rallies of a set: the score, how the point was made and, below it, by whom. */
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
  /** Rallies that are part of the best-of reel. */
  starred?: ReadonlySet<string>
  /** Rallies can be corrected here and taken out of the match. */
  editable?: CoachMatchState['match']
}>()
const emit = defineEmits<{ pick: [rallyId: string]; answered: []; removed: [rallyId: string] }>()
const known = computed(() => new Map(props.editable?.rallies.map(rally => [rally.id, rally])))
const rallyOf = (id: string) => known.value.get(id)
const clock = useWorkClock(() => props.stories)
/** Something about it is being worked on right now, not only waited for. */
const busy = (story: RallyStory) => !!story.work && !['serve', 'set'].includes(story.work.step)
const why = (story: RallyStory) => props.reasons?.get(story.rallyId)?.short ?? ''
/** Below the head: a doubt first, then the person, else how long the exchange was. */
const below = (story: RallyStory) => {
  const doubt = props.doubts?.get(story.rallyId)?.doubt.text
  if (doubt) return doubt
  const note = workNote(story, aboutSeconds(clock.left(story.rallyId)))
  if (note) return note
  if (story.player) return shortName(story.player.name)
  return story.contacts ? `${story.contacts} 次觸球` : ''
}
const what = (story: RallyStory) =>
  storyTitle(story, props.names) +
  (story.player ? ` · ${story.player.jersey} ${story.player.name}` : '')

const list = useTemplateRef<HTMLElement>('list')
/** What moves around the list: its own box, or the whole page on a phone. */
function scrollerOf(element: HTMLElement | null) {
  let box = element?.parentElement ?? null
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  return box ?? element?.parentElement ?? null
}
/** The line of the rally that plays stays in sight; the page around it does not move. */
let opened = false
async function follow() {
  await nextTick()
  const box = scrollerOf(list.value)
  const row = list.value?.querySelector<HTMLElement>('[aria-current]')
  if (!box || !row) return
  // Whoever opens a match sees the score first.
  if (!opened && row === list.value?.querySelector('button')) return void (opened = true)
  opened = true
  // Not offsetTop: the lines are contained, so that would be measured from their own line.
  const [line, whole] = [row.getBoundingClientRect(), box.getBoundingClientRect()]
  // On a phone the film stands over the upper part of what moves.
  const covered = Number.parseFloat(getComputedStyle(box).scrollPaddingTop) || 0
  const room = { top: whole.top + covered, bottom: whole.bottom, height: whole.height - covered }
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
        :class="[
          story.side ?? 'open',
          state?.(story.rallyId),
          busy(story) && ['busy', story.work!.step],
          { waits: story.work && !story.side && !busy(story) },
          { asks: nameOf && doubts?.get(story.rallyId)?.doubt.yes },
        ]"
        :disabled="!story.playable"
        :title="state ? cueWord(state(story.rallyId)) : why(story)"
        :aria-current="current === story.rallyId || undefined"
        :aria-label="`第 ${story.ordinal} 球，${story.home} 比 ${story.away}，${what(story)}，${why(story)}`"
        @click="emit('pick', story.rallyId)"
      >
        <span class="rallies__score"
          ><b>{{ story.home }}</b
          ><b>{{ story.away }}</b></span
        >
        <span class="rallies__copy">
          <strong
            ><i
              class="rallies__kind"
              :class="busy(story) ? '' : story.kind"
              aria-hidden="true" /><Transition name="settle" mode="out-in"
              ><span :key="storyHead(story)">{{ storyHead(story) }}</span></Transition
            ><UiTooltip v-if="starred?.has(story.rallyId)" :content="STAR_WHY" :delay="500"
              ><Star
                class="rallies__star"
                :size="14"
                fill="currentColor"
                role="img"
                aria-label="在精彩回顧裡" /></UiTooltip
          ></strong>
          <small :class="{ doubted: doubts?.has(story.rallyId) }"
            ><b v-if="story.player && !story.work && !doubts?.has(story.rallyId)">{{
              story.player.jersey
            }}</b
            >{{ below(story) }}</small
          >
        </span>
        <!-- Everything at the end shares one place, so that nothing moves when it changes. -->
        <span class="rallies__end">
          <!-- At the desk this place belongs to the buttons beside it. -->
          <span v-if="!editable" class="rallies__time"
            ><template v-if="story.playable"
              >{{ Math.round(story.seconds ?? 0) }} 秒</template
            ></span
          >
          <AudioLines
            v-if="current === story.rallyId && !state"
            class="rallies__now"
            :class="{ still: !playing }"
            :size="18"
            aria-hidden="true"
          />
          <span v-else-if="state?.(story.rallyId).air" class="rallies__word">播出中</span>
          <span v-else-if="state?.(story.rallyId).next" class="rallies__word">播出</span>
          <Play
            v-else-if="story.playable && !editable"
            class="rallies__play"
            :size="16"
            fill="currentColor"
            aria-hidden="true"
          />
        </span>
        <span
          v-if="busy(story) && clock.done(story.rallyId) !== null"
          class="rallies__done"
          role="progressbar"
          aria-label="分析進度"
          :aria-valuenow="Math.round(clock.done(story.rallyId)! * 100)"
          :style="{ '--done': clock.done(story.rallyId)! }"
        />
      </button>
      <WatchDoubtAnswer
        v-if="nameOf && doubts?.get(story.rallyId)?.doubt.yes"
        :rally="doubts.get(story.rallyId)!.rally"
        :doubt="doubts.get(story.rallyId)!.doubt"
        :name-of="nameOf"
        @answered="emit('answered')"
      />
      <WatchRallyMenu
        v-if="editable && rallyOf(story.rallyId)"
        :match="editable"
        :rally="rallyOf(story.rallyId)!"
      />
      <WatchRemoveRally
        v-if="editable && !state?.(story.rallyId).air"
        :rally-id="story.rallyId"
        :name="`第 ${story.ordinal} 球`"
        @removed="emit('removed', story.rallyId)"
      />
      <p v-if="story.missed" class="rallies__missed">
        這裡少拍到一球，{{ names[story.missed] }} 得分
      </p>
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
  grid-template-columns: minmax(0, 1fr) auto auto auto;
  content-visibility: auto;
  contain-intrinsic-size: auto 54px;
}
.rallies__missed {
  grid-column: 1 / -1;
  margin: 0;
  padding: var(--s2) var(--s4) var(--s2) calc(64px + var(--s3) + var(--s4));
  color: var(--text-2);
  font-size: 13px;
}
.rallies button {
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
.rallies__score {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  font-family: var(--figures);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.rallies__score b {
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: var(--text-2);
  font-weight: 500;
}
.rallies .home .rallies__score b:first-child {
  background: var(--home);
  color: var(--home-ink, #fff);
  font-weight: var(--weight-figure);
}
.rallies .away .rallies__score b:last-child {
  background: var(--away);
  color: var(--away-ink, #fff);
  font-weight: var(--weight-figure);
}
.rallies__copy {
  min-width: 0;
  display: grid;
  gap: 1px;
  line-height: 1.3;
}
.rallies__copy strong,
.rallies__copy small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rallies__copy strong {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.rallies .open strong,
.rallies strong:has(.point, .unknown) {
  color: var(--text-2);
  font-weight: var(--weight);
}
/* The colour of the hit, as on the line of time. A fault is hollow. */
.rallies__kind {
  --hit: var(--line-2);
  width: 8px;
  height: 8px;
  box-sizing: border-box;
  flex: none;
  border: 2px solid var(--hit);
  border-radius: 50%;
}
.rallies__kind.spike,
.rallies__kind.spike_error {
  --hit: var(--hit-attack);
}
.rallies__kind.ace,
.rallies__kind.serve_error {
  --hit: var(--hit-serve);
}
.rallies__kind.block {
  --hit: var(--hit-block);
}
.rallies__kind.block,
.rallies__kind.spike,
.rallies__kind.ace {
  background: var(--hit);
}
/* In the best-of reel. */
.rallies__star {
  flex: none;
  color: var(--ball);
}
.rallies__copy small {
  padding-left: 15px;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.rallies__copy small b {
  margin-right: 6px;
  color: var(--text);
  font-family: var(--figures);
  font-weight: var(--weight-strong);
}
.rallies__copy small.doubted {
  color: var(--warn);
}
.rallies .asks {
  grid-template-columns: 64px minmax(0, 1fr);
  padding-right: 0;
}
/* The question beside the line needs the room; how long the clip is can wait. */
.rallies .asks /* Nothing to say there: the words get the room. */
.rallies__end:not(:has(*)) {
  display: none;
}
.rallies__end {
  display: none;
}
.rallies__end {
  width: 52px;
  display: grid;
  align-items: center;
  justify-items: end;
}
.rallies__end > * {
  grid-area: 1 / 1;
  transition:
    opacity var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-out);
}
.rallies__time {
  color: var(--text-2);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.rallies__time:not(:only-child):not(:has(+ .rallies__play)) {
  opacity: 0;
}
.rallies__play {
  margin-right: 4px;
  opacity: 0;
  transform: scale(0.7);
}
.rallies__now {
  color: var(--ball);
}
.rallies__now.still {
  color: var(--text-2);
}
.rallies__word {
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--next);
  color: var(--ink);
  font-size: var(--text-xs);
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.rallies .air .rallies__word {
  background: var(--onair);
  color: #fff;
}
.rallies button[aria-current]:not(.next, .air) {
  background: var(--surface-2);
}
.rallies button:disabled {
  cursor: default;
}
/* How far the analysis is: along the foot of the line, where nothing has to move for it. */
.rallies__done {
  position: absolute;
  right: var(--s4);
  bottom: 0;
  left: var(--s4);
  height: 3px;
  overflow: hidden;
  border-radius: 2px;
  background: #ffffff14;
}
.rallies__done::before {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--text-2);
  transform: scaleX(var(--done));
  transform-origin: left;
  transition: transform 1s linear;
  content: '';
}
.rallies .analysis .rallies__done::before {
  background: var(--next);
}
.rallies .analysis .rallies__done::after {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, #ffffff59, transparent);
  animation: sweep 1.8s ease-in-out infinite;
  content: '';
}
@keyframes sweep {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(100%);
  }
}
.rallies .busy .rallies__kind {
  border-color: var(--text-2);
}
.rallies .busy.analysis .rallies__kind {
  border-color: var(--next) transparent var(--next) var(--next);
  animation: turn 0.9s linear infinite;
}
@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}
.rallies .open:is(.busy, .waits) .rallies__score {
  opacity: 0.35;
}
/* Nothing to do but to wait: a slow breath instead of work that goes round. */
.rallies .waits .rallies__kind {
  border-color: var(--text-2);
  animation: breathe 2.4s ease-in-out infinite;
}
@keyframes breathe {
  50% {
    opacity: 0.3;
  }
}
.settle-enter-active,
.settle-leave-active {
  transition:
    opacity 0.22s var(--ease-out),
    transform 0.22s var(--ease-out);
}
.settle-enter-from {
  opacity: 0;
  transform: translateY(5px);
}
.settle-leave-to {
  opacity: 0;
  transform: translateY(-5px);
}
@media (prefers-reduced-motion: reduce) {
  .rallies__done::before,
  .settle-enter-active,
  .settle-leave-active {
    transition: none;
  }
  .rallies__done::after,
  .rallies .busy .rallies__kind,
  .rallies .waits .rallies__kind {
    animation: none;
  }
}
.rallies button.next {
  background: color-mix(in srgb, var(--next) 18%, transparent);
}
.rallies button.air {
  background: color-mix(in srgb, var(--onair) 26%, transparent);
}
@media (hover: hover) {
  .rallies button:hover:not(:disabled, [aria-current], .next, .air) {
    background: #ffffff0d;
  }
  .rallies button:hover:not(:disabled) .rallies__time:has(+ .rallies__play) {
    opacity: 0;
  }
  .rallies button:hover:not(:disabled) .rallies__play {
    opacity: 1;
    transform: none;
  }
}
.rallies button:focus-visible {
  outline-offset: -2px;
}
</style>
