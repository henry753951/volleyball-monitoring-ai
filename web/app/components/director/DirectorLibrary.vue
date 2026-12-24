<script setup lang="ts">
import type { DirectorDesk, DirectorTab } from '~/composables/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coachDomain'
import type { DirectorBoard } from '~/utils/directorScenes'
import type { StageLeader, StageMoment, StageSheet } from '~/utils/stageHighlights'
import { stageTeams } from '~/utils/stagePresentation'

const props = defineProps<{
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  /** The figures could not be loaded. */
  failed: boolean
  boards: readonly DirectorBoard[]
  sheets: readonly StageSheet[]
  setNumber: number
  playable: readonly CoachRally[]
  moments: readonly StageMoment[]
  leaders: { home: StageLeader[]; away: StageLeader[] } | null
}>()
const emit = defineEmits<{ latest: []; retry: [] }>()
const { tab, setNumber: chosenSet, reelSet, cueState, pick } = props.desk

const TABS = [
  { value: 'boards', label: '畫面' },
  { value: 'rallies', label: '回合' },
  { value: 'reels', label: '精彩' },
  { value: 'players', label: '球員' },
]
const tabModel = computed({
  get: () => tab.value as string,
  set: value => (tab.value = value as DirectorTab),
})
const teams = computed(() => stageTeams(props.match))
const enabled = computed(() => new Set(props.playable.map(rally => rally.id)))
const sheet = computed(() => props.sheets.find(item => item.setNumber === props.setNumber) ?? null)
const setTabs = computed(() =>
  props.sheets.map(item => ({
    value: String(item.setNumber),
    label: `第 ${item.setNumber} 局`,
  })),
)
const rallySet = computed({
  get: () => String(props.setNumber),
  set: value => (chosenSet.value = Number(value)),
})
const reelTabs = computed(() => [{ value: 'all', label: '全場' }, ...setTabs.value])
const reelModel = computed({
  get: () => (reelSet.value === null ? 'all' : String(reelSet.value)),
  set: value => (reelSet.value = value === 'all' ? null : Number(value)),
})
</script>

<template>
  <section class="library" aria-label="可播出的內容">
    <div class="library__head">
      <UiTabs v-model="tabModel" variant="line" :options="TABS" aria-label="內容分類" />
      <template v-if="tab === 'rallies'">
        <UiTabs
          v-if="setTabs.length"
          v-model="rallySet"
          class="library__sets"
          variant="line"
          as="filter"
          :options="setTabs"
          aria-label="局"
        />
        <p v-if="teams" class="library__kits">
          <i class="home" />{{ teams.home.name }}<i class="away" />{{ teams.away.name }}
        </p>
        <UiButton v-if="playable.length" variant="secondary" @click="emit('latest')"
          >最新回合</UiButton
        >
      </template>
      <UiTabs
        v-else-if="tab === 'reels'"
        v-model="reelModel"
        class="library__sets"
        variant="line"
        as="filter"
        :options="reelTabs"
        aria-label="局"
      />
    </div>

    <div class="library__pane">
      <div v-if="tab === 'boards'" class="boards">
        <DirectorCue
          v-for="(item, index) in boards"
          :key="item.label"
          :label="item.label"
          :detail="item.detail"
          :hint="String(index + 1)"
          :state="cueState(item.scene)"
          :disabled="item.empty"
          @click="pick(item.scene)"
        />
      </div>
      <template v-else-if="tab === 'rallies'">
        <Scoresheet
          v-if="sheet"
          :points="sheet.points"
          :enabled="enabled"
          :state="id => cueState({ kind: 'rally', rallyId: id })"
          @pick="pick({ kind: 'rally', rallyId: $event })"
        />
        <UiState v-else compact title="還沒有回合" line="標好第一個回合後，會出現在這裡。" />
      </template>
      <template v-else-if="analytics">
        <DirectorReels v-if="tab === 'reels'" :desk="desk" :moments="moments" :leaders="leaders" />
        <DirectorSquads v-else :desk="desk" :match="match" :analytics="analytics" />
      </template>
      <UiState
        v-else-if="failed"
        kind="error"
        compact
        title="球員和精彩資料載入失敗"
        line="會自動再試，也可以現在重試。"
        @retry="emit('retry')"
      />
      <UiSkeleton v-else shape="rows" :count="4" />
    </div>
  </section>
</template>

<style scoped>
.library {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.library__head {
  height: var(--tap-lg);
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--s4);
  border-bottom: 1px solid var(--line);
}
.library__head > :first-child {
  flex: none;
}
.library__sets {
  flex: 0 1 auto;
  padding-left: var(--s4);
  border-left: 1px solid var(--line);
}
.library__sets :deep(.ui-tabs__trigger) {
  font-size: var(--text-md);
}
.library__kits {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0 0 0 auto;
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-sm);
  white-space: nowrap;
}
.library__kits i {
  width: 14px;
  height: 3px;
  flex: none;
  margin-left: var(--s2);
  background: var(--home);
}
.library__kits i.away {
  background: var(--away);
}
.library__kits + :deep(.ui-button) {
  flex: none;
}
.library__pane {
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
  padding: var(--s3) 0;
  contain: layout paint;
}
.boards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  grid-auto-rows: 64px;
  gap: var(--s2);
}
.boards :deep(.cue) {
  padding: var(--s2) var(--s3);
}
@media (max-width: 960px) {
  .library__kits {
    display: none;
  }
  .library__head > :deep(.ui-button) {
    margin-left: auto;
  }
}
</style>
