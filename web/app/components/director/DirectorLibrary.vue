<script setup lang="ts">
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coachDomain'
import type { DirectorBoard } from '~/utils/directorScenes'
import { pointReasons } from '~/utils/pointReason'
import { fitsFilter, rallyStories, STORY_FILTERS, type StoryFilter } from '~/utils/rallyStory'
import type { StageLeader, StageMoment, StageSheet } from '~/utils/stageHighlights'

/**
 * Everything that can go on air, at once: the screens on the left, the whole match rally by rally
 * in the middle, reels and players on the right.
 */
const props = defineProps<{
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  /** The figures could not be loaded. */
  failed: boolean
  boards: readonly DirectorBoard[]
  sheets: readonly StageSheet[]
  playable: readonly CoachRally[]
  moments: readonly StageMoment[]
  leaders: { home: StageLeader[]; away: StageLeader[] } | null
}>()
const emit = defineEmits<{ latest: []; retry: [] }>()
const { cueState, pick } = props.desk
const stories = computed(() => rallyStories(props.match, props.analytics))
const reasons = computed(() => pointReasons(props.match, props.analytics))
const names = computed(() => ({
  home: props.match.teams[0]?.name ?? '',
  away: props.match.teams[1]?.name ?? '',
}))
const setTabs = computed(() =>
  props.sheets.map(sheet => ({
    value: String(sheet.setNumber),
    label: `第 ${sheet.setNumber} 局`,
    count: result(sheet),
  })),
)
const setTab = computed({
  get: () => String(props.desk.setNumber.value ?? props.sheets.at(-1)?.setNumber ?? ''),
  set: value => (props.desk.setNumber.value = Number(value)),
})
const filter = ref<StoryFilter>('all')
const filterTab = computed({
  get: () => filter.value as string,
  set: value => (filter.value = value as StoryFilter),
})
const listed = computed(() =>
  stories.value.filter(
    story => String(story.setNumber) === setTab.value && fitsFilter(story, filter.value),
  ),
)
const nextRally = computed(() => {
  const next = props.desk.next.value
  return next.kind === 'rally' ? next.rallyId : null
})
const cueOf = (item: DirectorBoard) => {
  const state = cueState(item.scene)
  // A split screen stays the same tile, whatever is in its halves.
  if (item.scene.kind !== 'split') return state
  return {
    next: props.desk.next.value.kind === 'split',
    air: props.desk.air.value?.kind === 'split',
  }
}
const result = (sheet: StageSheet) => {
  const last = sheet.points.at(-1)
  return last ? `${last.home}:${last.away}` : ''
}
</script>

<template>
  <section class="library" aria-label="可播出的內容">
    <div class="zone zone--screens">
      <h2>畫面</h2>
      <div class="zone__list">
        <DirectorCue
          v-for="(item, index) in boards"
          :key="item.label"
          :label="item.label"
          :detail="item.detail"
          :hint="String(index + 1)"
          :state="cueOf(item)"
          :disabled="item.empty"
          @click="pick(item.scene)"
        />
      </div>
    </div>

    <div class="zone zone--match">
      <h2>
        <UiTabs
          v-if="sheets.length"
          v-model="setTab"
          as="filter"
          variant="line"
          :options="setTabs"
          aria-label="哪一局"
        />
        <UiButton v-if="playable.length" variant="secondary" @click="emit('latest')"
          >最新一球</UiButton
        >
      </h2>
      <UiTabs
        v-if="sheets.length"
        v-model="filterTab"
        class="zone__filter"
        as="filter"
        :options="STORY_FILTERS"
        fill
        aria-label="篩選"
      />
      <div class="zone__list">
        <WatchRallyList
          v-if="listed.length"
          :stories="listed"
          :names="names"
          :reasons="reasons"
          :current="nextRally"
          :state="id => cueState({ kind: 'rally', rallyId: id })"
          @pick="pick({ kind: 'rally', rallyId: $event })"
        />
        <UiState v-else-if="sheets.length" compact title="這一局沒有這種球" />
        <UiState
          v-if="!sheets.length"
          compact
          title="還沒有回合"
          line="AI 找到第一球後，會出現在這裡。"
        />
      </div>
    </div>

    <div class="zone zone--extras">
      <h2>集錦和球員</h2>
      <div class="zone__list">
        <template v-if="analytics">
          <DirectorReels :desk="desk" :moments="moments" :leaders="leaders" />
          <DirectorSquads :desk="desk" :match="match" :analytics="analytics" />
        </template>
        <UiState
          v-else-if="failed"
          kind="error"
          compact
          title="球員和集錦載入失敗"
          line="會自動再試，也可以現在重試。"
          @retry="emit('retry')"
        />
        <UiSkeleton v-else shape="rows" :count="4" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.library {
  height: 100%;
  display: grid;
  grid-template-columns: minmax(168px, 13vw) minmax(0, 1fr) minmax(230px, 21vw);
  gap: 2px;
}
.zone {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0 var(--s2);
  border-left: 1px solid var(--line);
}
.zone:first-child {
  padding-left: 0;
  border-left: 0;
}
.zone > h2 {
  height: 38px;
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--s3);
  margin: 0;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.zone > h2 small {
  color: var(--text-2);
  font-size: var(--text-xs);
  font-weight: var(--weight);
}
.zone > h2 :deep(.ui-button) {
  min-height: 30px;
  margin-left: auto;
}
.zone__list {
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
  padding-bottom: var(--s3);
  contain: layout paint;
}
.zone--screens .zone__list {
  display: grid;
  align-content: start;
  gap: 3px;
}
.zone--screens :deep(.cue) {
  min-height: 46px;
  padding: 4px var(--s3);
  gap: 0;
}
.zone--match > h2 {
  height: 44px;
}
.zone__filter {
  flex: none;
  margin-bottom: var(--s2);
}
.zone--extras :deep(.kinds) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 52px;
  gap: 3px;
}
.zone--extras :deep(.kinds .cue) {
  padding: 4px var(--s3);
}
.zone--extras :deep(.squads) {
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s2);
  margin-top: var(--s3);
}
.zone--extras :deep(.players) {
  grid-template-columns: minmax(0, 1fr);
}
/* A low window needs the room for the rallies. */
@media (max-height: 640px) {
  .zone__filter {
    display: none;
  }
}
@media (max-aspect-ratio: 1 / 1) {
  .library {
    grid-template-columns: 168px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  }
  .zone--match {
    grid-row: 1 / -1;
    grid-column: 2;
  }
  .zone--extras {
    padding-left: 0;
    border-left: 0;
  }
}
</style>
