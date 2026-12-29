<script setup lang="ts">
import { usePhone } from '~/composables/app/usePhone'
import { rallyName } from '~/utils/match/rallyName'
import { doubtsOf } from '~/utils/annotate/rallyReview'
import { SkipBack, SkipForward } from 'lucide-vue-next'
import { useLocalStorage } from '@vueuse/core'
import { pointReasons } from '~/utils/replay/pointReason'
import {
  fitsFilter,
  rallyStories,
  STORY_FILTERS,
  storyTitle,
  type StoryFilter,
} from '~/utils/match/rallyStory'
import { scoreProgressText } from '~/utils/match/scoreProgress'
import {
  liveCaptureId,
  newestRally,
  sidesOf,
  stageScore,
  stageSets,
  stageTeams,
} from '~/utils/stage/stagePresentation'

/** The match in one place: the picture, how the set went, and every rally. A pick plays right here. */
const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const coach = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { refreshIntervalMs: 15_000, profile: 'summary' })
const match = computed(() => coach.data.value?.match ?? null)
const teams = computed(() => (match.value ? stageTeams(match.value) : null))
const names = computed(() => ({
  home: teams.value?.home.name ?? '',
  away: teams.value?.away.name ?? '',
}))
const score = computed(() => (match.value ? stageScore(match.value, null) : null))
const sets = computed(() =>
  match.value ? stageSets(match.value).filter(set => set.home + set.away > 0) : [],
)
const captureId = computed(() => (match.value ? liveCaptureId(match.value) : null))
const startedAt = computed(
  () => match.value?.captures.find(item => item.id === captureId.value)?.started_at ?? null,
)
const stories = computed(() => (match.value ? rallyStories(match.value, analytics.data.value) : []))
const checks = usePointChecks(match)
const doubts = computed(() => {
  const rallies = new Map((match.value?.rallies ?? []).map(rally => [rally.id, rally]))
  return new Map(
    [...doubtsOf([...rallies.values()], checks.value)].flatMap(([id, doubt]) => {
      const rally = rallies.get(id)
      return rally ? [[id, { rally, doubt }] as const] : []
    }),
  )
})
const teamName = (id: string) => {
  const team = match.value?.teams.find(item => item.id === id)
  return team?.shortName || team?.name || '—'
}
const reasons = computed(() =>
  match.value ? pointReasons(match.value, analytics.data.value) : new Map(),
)

useShirtColors(match)

/* What was picked is in the address, so a link and the way back show the same rally. */
const picked = useMatchChoice('rally')
const current = computed(() => stories.value.find(story => story.rallyId === picked.value) ?? null)
/** Nothing picked: the live picture, or the first rally of a match that is over. */
const shown = computed(
  () =>
    current.value ??
    (captureId.value ? null : (stories.value.find(story => story.playable) ?? null)),
)
const asked = ref(0)
const setChoice = useMatchChoice('set', value => /^\d+$/.test(value))
const newest = computed(() => stories.value.at(-1)?.setNumber ?? 1)
const setNumber = computed({
  get: () => {
    const chosen = Number(setChoice.value)
    if (stories.value.some(story => story.setNumber === chosen)) return chosen
    return shown.value?.setNumber ?? newest.value
  },
  set: value => (setChoice.value = String(value)),
})
const filterChoice = useMatchChoice('show', value =>
  STORY_FILTERS.some(item => item.value === value && value !== 'all'),
)
const filter = computed({
  get: () => (filterChoice.value ?? 'all') as StoryFilter,
  set: value => (filterChoice.value = value === 'all' ? null : value),
})
const inSet = computed(() => stories.value.filter(story => story.setNumber === setNumber.value))
const filters = computed(() =>
  STORY_FILTERS.map(item => ({
    ...item,
    // Unknown is not zero.
    count:
      item.value === 'all' || !analytics.data.value
        ? undefined
        : inSet.value.filter(story => fitsFilter(story, item.value)).length,
  })),
)
const listed = computed(() => inSet.value.filter(story => fitsFilter(story, filter.value)))
const matching = computed(() =>
  filter.value === 'all' ? null : new Set(listed.value.map(story => story.rallyId)),
)

function play(rallyId: string) {
  picked.value = rallyId
  const story = stories.value.find(item => item.rallyId === rallyId)
  if (story && story.setNumber !== setNumber.value) setNumber.value = story.setNumber
  asked.value += 1
}
/** Along the filter, over the end of a set. */
const line = computed(() =>
  stories.value.filter(story => story.playable && fitsFilter(story, filter.value)),
)
/** The one that plays need not fit the filter: it still has a place among those that do. */
const place = computed(
  () => new Map(stories.value.map((story, index) => [story.rallyId, index] as const)),
)
const here = computed(() => place.value.get(shown.value?.rallyId ?? '') ?? null)
const before = computed(() =>
  here.value === null
    ? null
    : (line.value.findLast(story => place.value.get(story.rallyId)! < here.value!) ?? null),
)
const after = computed(() =>
  here.value === null
    ? null
    : (line.value.find(story => place.value.get(story.rallyId)! > here.value!) ?? null),
)
const phone = usePhone()
const goesOn = useLocalStorage('vollyai-plays-on', true, { initOnMounted: true })
function ended() {
  if (goesOn.value && after.value) play(after.value.rallyId)
}
const AHEAD = 2
useNextClips(
  () => match.value,
  () =>
    here.value === null
      ? []
      : line.value
          .filter(story => place.value.get(story.rallyId)! > here.value!)
          .slice(0, AHEAD)
          .map(story => story.rallyId),
)

const playing = ref(false)
const running = ref(false)
const delay = ref<number | null>(null)
function goLive() {
  picked.value = null
  setChoice.value = null
}
watch(shown, () => (playing.value = false))

const player = useTemplateRef<{ toggle: () => void; step: (by: -1 | 1) => void }>('player')
const OWN =
  'input, textarea, select, [role="slider"], [role="tab"], [role="dialog"], [contenteditable="true"]'
function onKey(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target as Element | null
  if (target?.closest?.(OWN)) return
  if (event.code === 'Space' && target?.closest?.('a, button')) return
  const actions: Record<string, () => void> = {
    Space: () => player.value?.toggle(),
    ArrowLeft: () => player.value?.step(-1),
    ArrowRight: () => player.value?.step(1),
    ArrowUp: () => before.value && play(before.value.rallyId),
    ArrowDown: () => after.value && play(after.value.rallyId),
  }
  const action = actions[event.code]
  if (!action) return
  event.preventDefault()
  action()
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
/** Why this team got the point: the rule that decided it, and what happened. */
const because = computed(() => {
  const reason = shown.value && reasons.value.get(shown.value.rallyId)
  return reason ? [reason.who, reason.how].filter(Boolean).join('。') : ''
})
</script>

<template>
  <section class="watch">
    <h1 class="page-heading" tabindex="-1">比賽</h1>
    <template v-if="match && score">
      <div class="watch__main">
        <WatchRallyPlayer
          :analytics="analytics.data.value"
          v-if="shown"
          ref="player"
          class="watch__picture"
          :match="match"
          :rally-id="shown.rallyId"
          :asked="asked"
          from="live"
          @ended="ended"
          @playing="playing = $event"
        >
          <template v-if="captureId" #corner
            ><UiButton variant="secondary" @click="goLive"
              ><i class="watch__dot" />回直播</UiButton
            ></template
          >
          <template #bar>
            <UiIconButton label="上一球" :disabled="!before" @click="before && play(before.rallyId)"
              ><SkipBack :size="19"
            /></UiIconButton>
            <UiIconButton label="下一球" :disabled="!after" @click="after && play(after.rallyId)"
              ><SkipForward :size="19"
            /></UiIconButton>
            <label v-if="!phone" class="watch__on"
              ><UiSwitch v-model="goesOn" aria-label="播完接下一球" /><span
                >接著播下一球</span
              ></label
            >
          </template>
          <template #settings
            ><label class="watch__setting"
              >接著播下一球<UiSwitch v-model="goesOn" aria-label="播完接下一球" /></label
          ></template>
        </WatchRallyPlayer>
        <WatchLivePlayer
          v-else-if="captureId"
          ref="player"
          class="watch__picture"
          :capture-id="captureId"
          :started-at="startedAt"
          :stories="stories"
          :sides="sidesOf(match, newestRally(match))"
          @live="running = $event"
          @delay="delay = $event"
        >
          <template #delay
            ><span v-if="running && delay" class="watch__quiet"
              >延遲 {{ delay.toFixed(1) }} 秒</span
            ></template
          >
          <template #bar
            ><span class="watch__quiet watch__progress">{{
              scoreProgressText(match)
            }}</span></template
          >
        </WatchLivePlayer>
        <UiState v-else class="watch__picture" title="還沒有回合" line="比賽開始後會出現在這裡。" />

        <div v-if="shown" class="watch__story" :class="shown.side ?? 'open'">
          <p>
            <b>第 {{ shown.setNumber }} 局 {{ rallyName(shown.ordinal) }}</b
            ><em>{{ shown.home }}:{{ shown.away }}</em
            ><strong>{{ storyTitle(shown, names) }}</strong
            ><span v-if="shown.player" class="watch__who"
              ><b>{{ shown.player.jersey }}</b
              >{{ shown.player.name }}</span
            >
          </p>
          <p v-if="because" class="watch__why">{{ because }}</p>
        </div>
        <WatchSetFlow
          class="watch__flow"
          :stories="inSet"
          :names="names"
          :current="shown?.rallyId"
          :matching="matching"
          @pick="play"
        />
      </div>

      <aside class="watch__side" aria-label="回合">
        <WatchScoreboard
          v-model="setNumber"
          class="watch__board"
          :score="score"
          :sets="sets"
          :playing="captureId ? newest : null"
        />
        <UiTabs
          v-model="filter"
          class="watch__filter"
          :fill="!phone"
          as="filter"
          variant="line"
          :options="filters"
          aria-label="篩選回合"
        />
        <div class="watch__list">
          <WatchRallyList
            v-if="listed.length"
            :stories="listed"
            :names="names"
            :reasons="reasons"
            :doubts="doubts"
            :name-of="teamName"
            @answered="coach.refresh"
            :current="shown?.rallyId"
            :playing="playing"
            @pick="play"
          />
          <UiState v-else compact title="這一局沒有這種球" />
        </div>
      </aside>
    </template>
    <UiState
      v-else-if="coach.error.value"
      kind="error"
      title="比賽讀不到"
      :line="coach.error.value.message"
      :error="coach.error.value"
      :retrying="coach.refreshing.value"
      @retry="coach.refresh"
    />
    <template v-else-if="coach.pending.value">
      <div class="watch__main"><div class="watch__picture watch__empty" /></div>
      <aside class="watch__side"><UiSkeleton :count="10" row="54px" /></aside>
    </template>
    <UiState v-else title="找不到場次" line="它可能已經刪除。">
      <UiButton to="/">回場次列表</UiButton>
    </UiState>
  </section>
</template>

<style scoped>
.watch {
  height: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(300px, 29vw, 400px);
}
.watch > :only-child,
.watch > h1 + :last-child:nth-child(2) {
  grid-column: 1 / -1;
}
.watch__main {
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.watch__main:has(:deep(.layer-picker.expanded)) :is(.watch__flow, .watch__story) {
  display: none;
}
.watch__picture {
  min-height: 0;
  flex: 1;
}
.watch__empty {
  background: #000;
}
.watch__story {
  --kit: var(--line-2);
  flex: none;
  display: grid;
  gap: 2px;
  margin: 0 var(--s4) var(--s3);
  padding-left: var(--s3);
  border-left: 3px solid var(--kit);
}
.watch__story.home {
  --kit: var(--home);
}
.watch__story.away {
  --kit: var(--away);
}
.watch__story p {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--s3);
  margin: 0;
  line-height: 1.5;
}
.watch__story b {
  color: var(--text-2);
  font-size: var(--text-md);
  font-weight: var(--weight);
}
.watch__story em {
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-style: normal;
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
}
.watch__story strong {
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.watch__story .watch__who {
  color: var(--text-2);
}
.watch__who b {
  margin-right: 6px;
  color: var(--text);
  font-family: var(--figures);
}
.watch__why {
  color: var(--text-2);
  font-size: var(--text-md);
}
.watch__flow {
  flex: none;
  padding: var(--s2) var(--s4) var(--s3);
  border-top: 1px solid var(--line);
}
.watch__dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--onair);
}
.watch__on {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: 0 var(--s2);
  color: var(--text-2);
  font-size: var(--text-md);
  white-space: nowrap;
  cursor: pointer;
}
.watch__quiet {
  color: var(--text-2);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight);
}
.watch__progress {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.watch__side {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--line);
}
.watch__board {
  flex: none;
  padding: var(--s3) var(--s4) var(--s2);
}
.watch__filter {
  flex: none;
  padding: 0 var(--s1);
  border-bottom: 1px solid var(--line);
}
.watch__list {
  position: relative;
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
/* A low window keeps the picture and the list; the course of the set needs room. */
@media (max-height: 640px) {
  .watch__flow {
    display: none;
  }
}
.watch__filter :deep(.ui-tabs__list) {
  gap: 0;
}
.watch__filter :deep(.ui-tabs__trigger) {
  gap: 4px;
  padding-inline: 3px;
  font-size: var(--text-sm);
  font-weight: var(--weight);
}
.watch__filter :deep(.ui-tabs__trigger[aria-pressed='true']) {
  font-weight: var(--weight-strong);
}
.watch__filter :deep(.ui-tabs__trigger small) {
  font-size: 11px;
}
@media (max-width: 900px) {
  .watch__on span {
    display: none;
  }
}
.watch__setting {
  min-height: var(--tap-lg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--text-md);
}
/* On a phone the film stays at the top and everything else moves under it, like in an app. */
@media (max-width: 760px) {
  .watch {
    /* The film, its line of time, the buttons and the two lines about the rally. */
    --held: calc(56.25vw + 160px);
    display: block;
    overflow: hidden auto;
    overscroll-behavior: contain;
    scroll-padding-top: calc(var(--held) + 44px);
  }
  .watch__main {
    position: sticky;
    z-index: 3;
    top: 0;
    min-height: var(--held);
    background: var(--bg);
  }
  .watch__picture {
    flex: none;
  }
  .watch__picture:not(.player) {
    height: calc(56.25vw + 104px);
  }
  .watch__story {
    min-height: 40px;
    align-content: center;
    gap: 0;
    margin: 0 var(--s3) var(--s2);
  }
  .watch__story p {
    flex-wrap: nowrap;
    gap: 0 var(--s2);
    overflow: hidden;
    line-height: 1.4;
    white-space: nowrap;
  }
  .watch__story p > b {
    display: none;
  }
  .watch__story .watch__who {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .watch__why {
    display: block !important;
    text-overflow: ellipsis;
  }
  .watch__side {
    display: block;
    border-top: 1px solid var(--line);
    border-left: 0;
  }
  .watch__board {
    padding: var(--s2) var(--s3);
  }
  .watch__filter {
    position: sticky;
    z-index: 2;
    top: var(--held);
    background: var(--bg);
  }
  .watch__filter :deep(.ui-tabs__trigger) {
    padding-inline: 10px;
    font-size: var(--text-md);
  }
  .watch__list {
    overflow: visible;
  }
  .watch__flow {
    display: none;
  }
}
</style>
