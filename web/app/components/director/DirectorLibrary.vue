<script setup lang="ts">
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import type { StageReelKind } from '~/lib/stage/stageLink'
import { reelLength, type ReelRules } from '~/utils/director/reelRules'
import { cueWord } from '~/utils/director/cueWord'
import { pointReasons } from '~/utils/replay/pointReason'
import { doubtsOf } from '~/utils/annotate/rallyReview'
import { fitsFilter, rallyStories, STORY_FILTERS, type StoryFilter } from '~/utils/match/rallyStory'
import {
  highlightedRallies,
  REEL_LABELS,
  reelSeconds,
  stageReel,
  type StageMoment,
  type StageSheet,
} from '~/utils/stage/stageHighlights'

/** Where the director looks for footage: one list, in the order of the match, one kind at a time. */
const props = defineProps<{
  compact?: boolean
  /** Under the picture all the time; then the look is one of the lists. */
  stacked?: boolean
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  /** The figures could not be loaded. */
  failed: boolean
  sheets: readonly StageSheet[]
  playable: readonly CoachRally[]
  moments: readonly StageMoment[]
}>()
const emit = defineEmits<{ latest: []; retry: []; look: [open: boolean] }>()
const { cueState, pick, reelSet } = props.desk
const TABS = [
  { value: 'rallies', label: '每一球' },
  { value: 'reels', label: '集錦' },
  { value: 'players', label: '球員' },
]
const tab = useState('desk-library', () => 'rallies')

const tabs = computed(() => [
  ...TABS,
  ...(props.compact ? [{ value: 'boards', label: '場景' }] : []),
  ...(props.stacked ? [{ value: 'look', label: '圖層' }] : []),
])
watch(
  [tab, () => props.stacked],
  ([value, stacked]) => {
    if (value === 'look' && !stacked) tab.value = 'rallies'
    else emit('look', value === 'look')
  },
  { immediate: true },
)
watch(
  () => props.compact,
  value => {
    if (!value && tab.value === 'boards') tab.value = 'rallies'
  },
  { immediate: true },
)
const stories = computed(() => rallyStories(props.match, props.analytics))
const reasons = computed(() => pointReasons(props.match, props.analytics))
const checks = usePointChecks(computed(() => props.match))
const doubts = computed(() => {
  const rallies = new Map(props.match.rallies.map(rally => [rally.id, rally]))
  return new Map(
    [...doubtsOf([...rallies.values()], checks.value)].flatMap(([id, doubt]) => {
      const rally = rallies.get(id)
      return rally ? [[id, { rally, doubt }] as const] : []
    }),
  )
})
const teamName = (id: string) => {
  const team = props.match.teams.find(item => item.id === id)
  return team?.shortName || team?.name || '—'
}
const rules = computed(() => props.desk.link.cue.value.reel as ReelRules)
const starred = computed(() => highlightedRallies(props.moments, rules.value))
const names = computed(() => ({
  home: props.match.teams[0]?.name ?? '',
  away: props.match.teams[1]?.name ?? '',
}))
const setLabel = (value: number) => (props.sheets.length > 3 ? String(value) : `第${value}局`)
const sets = computed(() =>
  props.sheets.map(sheet => ({
    value: String(sheet.setNumber),
    label: setLabel(sheet.setNumber),
  })),
)
const set = computed({
  get: () => String(props.desk.setNumber.value ?? props.sheets.at(-1)?.setNumber ?? ''),
  set: value => (props.desk.setNumber.value = Number(value)),
})
const filter = ref<string>('all')
/** Gone from the list at once; the match follows a moment later. */
const removed = shallowRef<ReadonlySet<string>>(new Set())
function forget(rallyId: string) {
  removed.value = new Set([...removed.value, rallyId])
  if (nextRally.value === rallyId) props.desk.choose({ kind: 'card' })
}
const listed = computed(() =>
  stories.value.filter(
    story =>
      !removed.value.has(story.rallyId) &&
      String(story.setNumber) === set.value &&
      fitsFilter(story, filter.value as StoryFilter),
  ),
)
const nextRally = computed(() => {
  const next = props.desk.next.value
  return next.kind === 'rally' ? next.rallyId : null
})
const reelOf = computed({
  get: () => (reelSet.value === null ? 'all' : String(reelSet.value)),
  set: value => (reelSet.value = value === 'all' ? null : Number(value)),
})
const reels = computed(() =>
  (Object.keys(REEL_LABELS) as StageReelKind[]).map(reel => {
    const scene = { kind: 'reel', reel, setNumber: reelSet.value, rosterEntryId: null } as const
    const picked = stageReel(props.moments, scene, rules.value)
    return { scene, label: REEL_LABELS[reel], count: picked.length, seconds: reelSeconds(picked) }
  }),
)
</script>

<template>
  <section
    class="library"
    :data-own-enter="compact || undefined"
    :class="{ compact }"
    aria-label="可播出的影片"
  >
    <UiTabs v-model="tab" variant="line" :options="tabs" :fill="compact" aria-label="影片種類" />
    <template v-if="tab === 'rallies'">
      <div v-if="sheets.length" class="library__pick">
        <UiTabs v-model="set" as="filter" fill :options="sets" aria-label="哪一局" />
        <UiSelect v-model="filter" :options="STORY_FILTERS" aria-label="哪種球" />
      </div>
      <div class="library__list">
        <WatchRallyList
          v-if="listed.length"
          :stories="listed"
          :names="names"
          :reasons="reasons"
          :doubts="doubts"
          :starred="starred"
          :name-of="teamName"
          :current="nextRally"
          :state="id => cueState({ kind: 'rally', rallyId: id })"
          :editable="match"
          @pick="pick({ kind: 'rally', rallyId: $event })"
          @removed="forget"
        />
        <UiState
          v-else
          compact
          :title="sheets.length ? '這一局沒有這種球' : '還沒有回合'"
          :line="sheets.length ? undefined : 'AI 找到第一球後，會出現在這裡。'"
        />
      </div>
      <UiButton
        v-if="playable.length && !stacked"
        variant="secondary"
        block
        class="library__latest"
        aria-keyshortcuts="l"
        @click="emit('latest')"
        >跳到最新一球</UiButton
      >
    </template>
    <template v-else-if="tab === 'reels'">
      <div v-if="sets.length > 1" class="library__pick one">
        <UiTabs
          v-model="reelOf"
          as="filter"
          fill
          :options="[{ value: 'all', label: '全場' }, ...sets]"
          aria-label="集錦取哪一局"
        />
      </div>
      <DirectorReelRules
        :rules="rules"
        :count="reels[0]?.count ?? 0"
        :seconds="reels[0]?.seconds ?? 0"
        @change="desk.setReelRules($event)"
      />
      <div class="library__list reels">
        <button
          v-for="item in reels"
          :key="item.scene.reel"
          type="button"
          :class="cueState(item.scene)"
          :disabled="!item.count"
          @click="pick(item.scene)"
        >
          <strong>{{ item.label }}</strong
          ><i v-if="item.count">{{ cueWord(cueState(item.scene)) }}</i
          ><span>{{
            item.count ? `${item.count} 球 · ${reelLength(item.seconds)}` : '還沒有'
          }}</span>
        </button>
      </div>
    </template>
    <div v-else-if="tab === 'boards'" class="library__list"><slot /></div>
    <div v-else-if="tab === 'look'" class="library__list library__look"><slot name="look" /></div>
    <div v-else class="library__list">
      <DirectorPlayers
        v-if="analytics"
        :desk="desk"
        :match="match"
        :analytics="analytics"
        :moments="moments"
      />
      <UiState
        v-else-if="failed"
        kind="error"
        compact
        title="球員載入失敗"
        line="會自動再試，也可以現在重試。"
        @retry="emit('retry')"
      />
      <UiSkeleton v-else :count="6" row="56px" />
    </div>
  </section>
</template>

<style scoped>
.library {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--line);
}
.library > :first-child {
  flex: none;
  /* The words of the tabs, the picks and the lines below start at the same place. */
  padding: 0 2px;
  border-bottom: 1px solid var(--line);
}
.library__pick {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 96px;
  align-items: stretch;
  gap: var(--s2);
  padding: var(--s3) var(--s4);
}
.library__pick :deep(.ui-tabs__list) {
  height: 32px;
  box-sizing: border-box;
}
.library__pick :deep(.ui-select__trigger),
.library__pick > :deep(button) {
  width: 100%;
  height: 32px;
  min-height: 32px;
  box-sizing: border-box;
  border-radius: var(--r2);
  font-size: var(--text-sm);
}
.library__pick.one {
  grid-template-columns: 1fr;
}
.library__list {
  position: relative;
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.library__list :deep(.players) {
  padding: 0 var(--s4);
}
.library__list :deep(.rallies button) {
  min-height: 48px;
}
.library__latest {
  flex: none;
  border-radius: 0;
}
.reels button {
  --mark: var(--text);
  position: relative;
  width: 100%;
  min-height: 60px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4);
  border: 0;
  border-bottom: 1px solid var(--line);
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.reels strong {
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.reels i {
  position: absolute;
  right: var(--s4);
  padding: 1px 8px;
  background: var(--mark);
  color: var(--ink);
  font-size: var(--text-xs);
  font-style: normal;
  font-weight: var(--weight-strong);
  opacity: 0;
  white-space: nowrap;
}
.reels .next i,
.reels .air i,
.reels button:hover i,
.reels button:focus-visible i {
  opacity: 1;
}
.reels .air i {
  color: #fff;
}
/* The word of the button takes the place of the length. */
.reels .next span,
.reels .air span,
.reels button:hover:not(:disabled) span,
.reels button:focus-visible span {
  opacity: 0;
}
.reels span {
  margin-left: auto;
  white-space: nowrap;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.reels button:hover:not(:disabled, .next, .air) {
  background: #ffffff0d;
}
.reels button:disabled {
  color: var(--text-2);
  cursor: default;
}
.reels button.next {
  --mark: var(--next);
  background: color-mix(in srgb, var(--next) 24%, transparent);
}
.reels button.air {
  --mark: var(--onair);
  background: color-mix(in srgb, var(--onair) 34%, transparent);
}
.compact.library > :first-child {
  padding-inline: var(--side);
}
.compact .library__pick {
  padding: 10px var(--side);
}
.compact .library__list :deep(.rallies button) {
  min-height: 64px;
}
.compact .library__pick :deep(.ui-tabs__trigger) {
  min-height: 44px;
}
.compact .library__pick :deep(.ui-select__trigger),
.compact .library__pick :deep(.ui-tabs__list),
.compact .library__latest {
  min-height: 50px;
}
.compact .library__list :deep(.players__row button) {
  min-height: 44px;
}
.compact .library__list {
  scrollbar-width: thin;
}
.library__look {
  padding: 0 var(--side) var(--s3);
}
@media (orientation: portrait) {
  .compact .library__pick {
    padding: var(--s2) var(--s3);
  }
  .compact .library__pick :deep(:is(.ui-select__trigger, .ui-tabs__list)) {
    min-height: 40px;
    height: 40px;
  }
  .compact .library__pick :deep(.ui-tabs__trigger) {
    min-height: 36px;
  }
  .compact .library__list :deep(.rallies button) {
    min-height: 54px;
  }
}
</style>
