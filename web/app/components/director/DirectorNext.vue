<script setup lang="ts">
import { useElementSize, useIntervalFn } from '@vueuse/core'
import { Pause, Play } from 'lucide-vue-next'
import type StageRally from '~/components/stage/StageRally.vue'
import { createReplayClock } from '~/utils/replayClock'

import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { DirectorStatusState } from '~/composables/useDirectorStatus'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coachDomain'
import {
  DEFAULT_CUE,
  sameScene,
  type StageCue,
  type StagePlayback,
  type StageScene,
} from '~/lib/stageLink'
import { cueWord } from '~/utils/cueWord'
import { ENOUGH_BALLS, isIn, sceneSpots, type ZonesScene } from '~/utils/courtZones'
import { pointReasons } from '~/utils/pointReason'
import { rallyStories, storyTitle } from '~/utils/rallyStory'
import { showShare } from '~/utils/directorStatus'
import type { StageSheet } from '~/utils/stageHighlights'
import { stageTeams } from '~/utils/stagePresentation'

/** What was picked: how it will look, the few things that can be chosen for it, and the button. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  compact?: boolean
  expanded?: boolean
  desk: DirectorDesk
  status: DirectorStatusState
  asked: boolean
  title: string
  playable: readonly CoachRally[]
  sheets: readonly StageSheet[]
  live: boolean
}>()
const emit = defineEmits<{ take: []; preview: [] }>()
const { link, next, air, transport, choose, setPlayback, startFrom, setNumber } = props.desk
const { clip, health, waiting } = props.status

const cue = computed<StageCue>(() => {
  const { scorebug, corner, colors, playback } = link.cue.value as StageCue
  const id = JSON.stringify(next.value)
  return {
    ...DEFAULT_CUE,
    scorebug,
    corner,
    colors: kitsOf(props.match.id, colors),
    playback,
    id,
    sceneId: id,
    scene: next.value,
  }
})
/** Behind a replay the copy shows that replay, not the match. */
const picture = computed(() =>
  next.value.kind !== 'live' || air.value?.kind === 'rally' || air.value?.kind === 'reel'
    ? null
    : link.picture.value,
)
/**
 * The big screen loads the next clip onto this computer; the preview takes that copy. Asking for it
 * here too would take half of the line. An answer that never comes must not keep it empty.
 */
const ANSWER_MS = 3_000
const stageLoads = computed(() => {
  if (!link.connected.value || !health.value || link.remote.status.value === 'paired') return false
  const { state } = clip.value
  return (
    (air.value !== null && sameScene(air.value, next.value)) ||
    state === 'loading' ||
    (state === 'checking' && health.value.at - props.desk.pickedAt.value < ANSWER_MS)
  )
})
// Keep the queued rally and its controls local, even on a paired phone.
const preview = useTemplateRef<InstanceType<typeof StageRally>>('preview')
const frame = useTemplateRef<HTMLDivElement>('frame')
const { width } = useElementSize(frame)
const clock = createReplayClock()
const paused = ref(false)
const duration = ref(0)
const failed = ref(false)
function syncPreview() {
  const current = preview.value?.transport()
  paused.value = current?.paused ?? false
  duration.value = current?.duration ?? 0
  clock.seconds.value = current?.at ?? 0
}
function togglePreview() {
  preview.value?.control({ action: 'toggle' })
  syncPreview()
}
const poll = useIntervalFn(syncPreview, 200, { immediate: false })
watch(preview, player => {
  failed.value = false
  if (player) poll.resume()
  else poll.pause()
  syncPreview()
})
const already = computed(() => air.value !== null && sameScene(air.value, next.value))
const again = computed(() => already.value && transport.value?.kind !== 'still')
const word = computed(() => (link.connected.value ? '播出' : '預演'))
const button = computed(() => {
  if (waiting.value) return { title: '載好就播出', note: showShare(clip.value.progress), off: true }
  if (clip.value.state === 'failed') return { title: '這段影片讀不到', note: '換一段', off: true }
  if (again.value) return { title: '再播一次', note: '', off: false }
  if (already.value) return { title: '正在畫面上', note: '', off: true }
  return {
    title: word.value,
    note: clip.value.state === 'loading' ? `載入 ${showShare(clip.value.progress)}` : '',
    off: !props.asked,
  }
})

/* A rally says in words what it is, so nobody has to play it to know. */
const story = computed(() => {
  const scene = next.value
  return scene.kind === 'rally'
    ? (rallyStories(props.match, props.analytics).find(item => item.rallyId === scene.rallyId) ??
        null)
    : null
})
const why = computed(() =>
  story.value
    ? pointReasons(props.match, props.analytics).get(story.value.rallyId)?.short
    : undefined,
)
const names = computed(() => ({
  home: props.match.teams[0]?.name ?? '',
  away: props.match.teams[1]?.name ?? '',
}))
/* As everywhere on the desk: a press on what is chosen already puts it on air. */
let chosenBefore: Element | null = null
const optionAt = (event: Event) =>
  (event.target as Element).closest('.ui-tabs__trigger[aria-pressed]')
function press(event: Event) {
  const option = optionAt(event)
  chosenBefore = option?.getAttribute('aria-pressed') === 'true' ? option : null
}
function pressed(event: Event) {
  // The settings of the match itself are no pictures.
  if (
    next.value.kind !== 'live' &&
    !button.value.off &&
    chosenBefore &&
    optionAt(event) === chosenBefore
  )
    emit('take')
  chosenBefore = null
}
/** Under the mouse: what a press on this option does. */
const over = shallowRef<Element | null>(null)
const overWord = computed(() => {
  // Read again after a press, when another option is the chosen one.
  const state = { next: next.value.kind !== 'live', air: already.value }
  if (!over.value || !state.next) return ''
  const chosen = over.value === chosenOver.value
  return chosen ? (state.air ? '播出中' : cueWord(state)) : cueWord({ next: false, air: false })
})
const chosenOver = shallowRef<Element | null>(null)
function hover(event: PointerEvent) {
  over.value = event.pointerType === 'mouse' ? optionAt(event) : null
  readChosen()
}
function readChosen() {
  chosenOver.value = over.value?.getAttribute('aria-pressed') === 'true' ? over.value : null
}
watch(next, readChosen, { flush: 'post' })

const teams = computed(() => stageTeams(props.match))
/* The match played back */
const rallies = computed(() =>
  props.playable.map(rally => ({
    value: rally.id,
    label: `第 ${rally.display_set_number} 局 第 ${rally.display_ordinal} 球`,
  })),
)
const from = ref('')
watch(from, id => id && startFrom(id))
const matchEnd = computed({
  get: () => link.cue.value.playback.matchEnd as string,
  set: value => setPlayback({ matchEnd: value as StagePlayback['matchEnd'] }),
})
/* One set */
const sets = computed(() =>
  props.sheets.map(sheet => ({
    value: String(sheet.setNumber),
    label: `第 ${sheet.setNumber} 局`,
  })),
)
const set = computed({
  get: () =>
    String((next.value.kind === 'flow' ? next.value.setNumber : null) ?? sets.value.at(-1)?.value),
  set: value => {
    setNumber.value = Number(value)
    choose({ kind: 'flow', setNumber: Number(value) })
  },
})
/* Where the balls come down */
const zones = computed(() => (next.value.kind === 'zones' ? next.value : null))
const change = (part: Partial<ZonesScene>) =>
  zones.value && choose({ ...zones.value, ...part } as StageScene)
const zoneSide = computed({
  get: () => zones.value?.side ?? 'home',
  // Pressed on the side that is chosen already, it must not lose the player.
  set: value =>
    value !== zones.value?.side && change({ side: value as 'home' | 'away', rosterEntryId: null }),
})
const zoneShow = computed({
  get: () => (zones.value?.show ?? 'attack') as string,
  // Where a team loses its points is about no single player.
  set: value =>
    change({
      show: value as ZonesScene['show'],
      ...(value === 'weak' ? { rosterEntryId: null } : {}),
    }),
})
const SHOWS = [
  { value: 'attack', label: '殺球' },
  { value: 'serve', label: '發球' },
  { value: 'weak', label: '失分' },
]
const sides = computed(() => [
  { value: 'home', label: teams.value?.home.name ?? '' },
  { value: 'away', label: teams.value?.away.name ?? '' },
])
const zoneCut = computed({
  get: () => (zones.value?.fine ? 'fine' : 'nine'),
  set: value => change({ fine: value === 'fine' }),
})
const speeds = computed(() => (next.value.kind === 'speeds' ? next.value : null))
const speedShow = computed({
  get: () => (speeds.value?.show ?? 'both') as string,
  set: value =>
    choose({ kind: 'speeds', ...(value === 'both' ? {} : { show: value }) } as StageScene),
})
/* Every ball in the air */
const routes = computed(() => (next.value.kind === 'routes' ? next.value : null))
const routeSide = computed({
  get: () => routes.value?.side ?? 'both',
  set: value =>
    routes.value &&
    value !== (routes.value.side ?? 'both') &&
    choose({
      ...routes.value,
      side: value === 'both' ? null : (value as 'home' | 'away'),
      rosterEntryId: null,
    }),
})
const routeShow = computed({
  get: () => (routes.value?.show ?? 'all') as string,
  set: value => routes.value && choose({ ...routes.value, show: value } as StageScene),
})
const ROUTES = [
  { value: 'all', label: '全部' },
  { value: 'serve', label: '發球' },
  { value: 'spike', label: '殺球' },
  { value: 'won', label: '得分' },
]
const few = computed(() => {
  if (!zones.value || !teams.value || !props.analytics) return null
  const count = sceneSpots(props.analytics, teams.value, zones.value).filter(isIn).length
  return count < ENOUGH_BALLS ? `只有 ${count} 球，先不要給觀眾看` : null
})
</script>

<template>
  <section class="next" :class="{ compact }" aria-label="下一個">
    <header>
      <b>下一個</b><span>{{ title }}</span>
      <button
        v-if="compact"
        class="peek"
        type="button"
        :aria-expanded="expanded"
        @click="emit('preview')"
      >
        {{ expanded ? '看目前' : '預覽' }}
      </button>
    </header>
    <Teleport defer to="#director-next-slot" :disabled="!compact">
      <div
        v-if="!compact || expanded"
        ref="frame"
        class="next__picture"
        :class="{ mobile: compact }"
      >
        <div
          v-if="compact && next.kind === 'rally'"
          class="preview-film"
          :style="{ transform: 'scale(' + width / 1920 + ')' }"
        >
          <StageRally
            :key="next.rallyId"
            ref="preview"
            :rally-id="next.rallyId"
            :match="match"
            :analytics="analytics"
            :colors="cue.colors"
            :layers="link.layers.value"
            :level="0"
            playing
            again
            @state="failed = $event === 'failed'"
          />
        </div>
        <StageProgram
          v-else
          :match="match"
          :analytics="analytics"
          :cue="cue"
          :picture="picture"
          :wait="stageLoads"
          still
        />
        <span
          v-if="compact && next.kind === 'rally' && !duration"
          class="preview-loading"
          role="status"
        >
          {{ failed ? '這段預覽讀不到' : '載入預覽中…' }}
        </span>
      </div>
      <div v-if="compact && expanded" class="preview-controls">
        <template v-if="next.kind === 'rally'">
          <div class="preview-summary">
            <template v-if="story"
              ><b>{{ story.home }} : {{ story.away }}</b
              ><span>{{ storyTitle(story, names) }}</span
              ><small>{{ story.contacts }} 次觸球</small></template
            >
            <span v-else>{{ title }}</span>
          </div>
          <div class="preview-transport">
            <UiIconButton
              :label="paused ? '播放待播預覽' : '暫停待播預覽'"
              :disabled="!duration"
              @click="togglePreview"
            >
              <Play v-if="paused" :size="18" fill="currentColor" /><Pause
                v-else
                :size="18"
                fill="currentColor"
              />
            </UiIconButton>
            <ReplayTimeline
              :clock="clock"
              :duration="duration"
              :touches="[]"
              @seek="preview?.control({ action: 'seek', at: $event })"
            />
          </div>
        </template>
        <p v-else>預覽中，按「{{ word }}」切換畫面</p>
      </div>
    </Teleport>
    <button
      type="button"
      class="next__take"
      :class="{ again }"
      :disabled="button.off"
      @click="emit('take')"
    >
      {{ button.title }}<small v-if="button.note">{{ button.note }}</small>
      <i
        v-if="clip.state === 'loading' || waiting"
        :style="{ transform: `scaleX(${Math.max(0.02, clip.progress)})` }"
      />
    </button>
    <div v-if="story && !compact" class="next__story">
      <p>
        <b>{{ story.home }}:{{ story.away }}</b
        ><strong>{{ storyTitle(story, names) }}</strong>
      </p>
      <p v-if="story.player">{{ story.player.jersey }} {{ story.player.name }}</p>
      <p>
        {{ story.contacts }} 次觸球<template v-if="why"> · {{ why }}</template>
      </p>
    </div>
    <div
      v-if="!compact || expanded"
      class="next__more"
      :class="{ cues: next.kind !== 'live', air: already }"
      @pointerdown="press"
      @click="pressed"
      @pointerover="hover"
      @pointerleave="over = null"
    >
      <template v-if="next.kind === 'live' && !live">
        <UiSelect
          v-model="from"
          :options="rallies"
          placeholder="接著播"
          aria-label="從哪一球開始"
        />
        <UiTabs
          v-model="matchEnd"
          as="filter"
          fill
          :options="[
            { value: 'loop', label: '播完重來' },
            { value: 'stop', label: '播完看比分' },
          ]"
          aria-label="整場播完後"
        />
      </template>
      <UiTabs
        v-else-if="next.kind === 'flow' && sets.length > 1"
        v-model="set"
        as="filter"
        fill
        :options="sets"
        aria-label="第幾局"
      />
      <template v-else-if="zones">
        <UiTabs v-model="zoneSide" as="filter" fill :options="sides" aria-label="哪一隊" />
        <UiTabs v-model="zoneShow" as="filter" fill :options="SHOWS" aria-label="看什麼" />
        <p v-if="few">{{ few }}</p>
        <UiTabs
          v-model="zoneCut"
          as="filter"
          fill
          :options="[
            { value: 'nine', label: '九格' },
            { value: 'fine', label: '細格' },
          ]"
          aria-label="格子大小"
        />
      </template>
      <template v-else-if="speeds">
        <UiTabs
          v-model="speedShow"
          as="filter"
          fill
          :options="[
            { value: 'both', label: '發球和殺球' },
            { value: 'serve', label: '發球' },
            { value: 'spike', label: '殺球' },
          ]"
          aria-label="看哪一種"
        />
      </template>
      <template v-else-if="routes">
        <UiTabs
          v-model="routeSide"
          as="filter"
          fill
          :options="[{ value: 'both', label: '兩隊' }, ...sides]"
          aria-label="哪一隊"
        />
        <UiTabs v-model="routeShow" as="filter" fill :options="ROUTES" aria-label="看哪些球" />
      </template>
      <small v-if="overWord" class="next__word">{{ overWord }}</small>
    </div>
  </section>
</template>

<style scoped>
.next {
  min-width: 0;
  /* In a low, wide window what is next must not become larger than what is on air. */
  max-width: calc(var(--air) * 0.66);
}
.next header {
  height: 40px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--text-md);
}
.next header b {
  flex: none;
  padding: 2px 10px;
  background: var(--next);
  color: var(--ink);
  font-size: var(--text-sm);
}
.next header span {
  min-width: 0;
  overflow: hidden;
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.next__picture {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  outline: 2px solid var(--next);
  background: #000;
  contain: strict;
}
.next__take {
  position: relative;
  width: 100%;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s3);
  overflow: hidden;
  margin-top: 10px;
  border: 0;
  border-radius: var(--r1);
  background: var(--onair);
  color: #fff;
  font: inherit;
  font-size: var(--text-xl);
  font-weight: var(--weight-figure);
  cursor: pointer;
  transition: transform var(--t-press) ease-out;
}
.next__take:active:not(:disabled) {
  transform: translateY(1px);
}
.next__take small {
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
}
.next__take.again {
  background: var(--fill);
  color: var(--on-fill);
}
.next__take:disabled {
  background: var(--surface-2);
  color: var(--text-2);
  cursor: default;
}
.next__take i {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 4px;
  background: #ffffffb3;
  transform-origin: 0 50%;
}
.next__story {
  margin-top: 14px;
}
.next__story p {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
  line-height: 1.7;
}
.next__story b {
  color: var(--text);
  font-family: var(--figures);
  font-size: var(--text-xl);
}
.next__story strong {
  color: var(--text);
  font-size: var(--text-base);
}
@media (max-height: 539px) {
  .next__story {
    display: none;
  }
}
.next__more {
  display: grid;
  gap: var(--s2);
  margin-top: 10px;
}
.next__more :deep(.ui-tabs__trigger) {
  min-height: 36px;
  font-size: var(--text-sm);
}
.next__more :deep(.ui-tabs__trigger span) {
  overflow: hidden;
  text-overflow: ellipsis;
}
/* The same two colours as everywhere: what is chosen is next, or on air. */
.next__more.cues :deep(.ui-tabs__trigger[data-state='active']) {
  box-shadow: inset 0 -2px var(--next);
}
.next__more.cues.air :deep(.ui-tabs__trigger[data-state='active']) {
  box-shadow: inset 0 -2px var(--onair);
}
.next__word {
  color: var(--text-2);
  font-size: var(--text-xs);
}
.next__more p {
  margin: 0;
  color: var(--warn);
  font-size: var(--text-sm);
}
.next.compact {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 0 10px;
  width: 100%;
  max-width: none;
  padding: 6px 8px 6px 12px;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--next) 7%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--next) 24%, var(--line));
  border-radius: 14px;
}
.compact header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  height: auto;
  gap: 2px 4px;
}
.compact header b {
  background: none;
  color: var(--next);
  font-size: 12px;
  line-height: 1.4;
  padding: 0;
}
.compact header span {
  grid-row: 2;
  font-size: 15px;
}
.peek {
  grid-column: 2;
  grid-row: 1/3;
  background: none;
  border: 0;
  color: var(--text-2);
  cursor: pointer;
  font-size: 14px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
}
.compact .next__take {
  grid-row: 1;
  grid-column: 2;
  width: auto;
  min-width: 74px;
  max-width: 112px;
  padding-inline: 13px;
  height: 44px;
  line-height: 1.2;
  font-size: 16px;
  border-radius: 10px;
  margin: 0;
  flex-wrap: wrap;
  align-content: center;
  gap: 0 4px;
}
.compact .next__take:not(:disabled):not(.again) {
  background: var(--next);
  color: var(--ink);
}
.compact .next__picture,
.compact .next__story,
.compact .next__more {
  grid-column: 1/-1;
  min-width: 0;
}
.next__picture.mobile {
  margin: 0 auto;
  outline: none;
  border-radius: 8px;
  width: var(--monitor-width);
}
.preview-film {
  position: absolute;
  width: 1920px;
  height: 1080px;
  transform-origin: top left;
}
.preview-loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: white;
}
.preview-controls {
  height: calc(44px + var(--monitor-line));
  display: grid;
  align-content: center;
  color: var(--text-2);
  font-size: 14px;
}
.preview-controls p {
  text-align: center;
  margin: 0;
}
.preview-summary,
.preview-transport {
  display: flex;
  align-items: center;
  gap: 12px;
}
.preview-summary {
  height: var(--monitor-line);
  overflow: hidden;
  white-space: nowrap;
}
.preview-summary b {
  color: var(--next);
  font-variant-numeric: tabular-nums;
}
.preview-summary span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text);
}
.preview-transport :deep(.replay-timeline) {
  flex: 1;
  padding: 0 4px 0 0;
}
.preview-transport :deep(.replay-timeline__track) {
  height: 44px;
}
.compact .next__more:empty {
  display: none;
}
</style>
