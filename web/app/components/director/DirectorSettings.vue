<script setup lang="ts">
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { CoachRally } from '~/lib/coachDomain'
import type { StagePane, StagePlayback } from '~/lib/stageLink'
import type { StageSheet } from '~/utils/stageHighlights'

/** The settings of what is chosen. Another choice brings other settings. */
const props = defineProps<{
  desk: DirectorDesk
  playable: readonly CoachRally[]
  sheets: readonly StageSheet[]
  /** A live source is on. */
  live: boolean
}>()
const { next, link, choose, setPlayback, startFrom, setAutoReplay, reelSet, setNumber } = props.desk
const playback = computed(() => link.cue.value.playback)

const RATES = [
  { value: '1', label: '1×' },
  { value: '0.5', label: '0.5×' },
  { value: '0.25', label: '0.25×' },
]
const rate = computed({
  get: () => String(playback.value.rate),
  set: value => setPlayback({ rate: Number(value) as StagePlayback['rate'] }),
})
const matchEnd = computed({
  get: () => playback.value.matchEnd as string,
  set: value => setPlayback({ matchEnd: value as StagePlayback['matchEnd'] }),
})
const after = computed({
  get: () => playback.value.after as string,
  set: value => setPlayback({ after: value as StagePlayback['after'] }),
})
/** A split screen stays until something else is chosen, so its replay repeats or stands still. */
const splitAfter = computed({
  get: () => (playback.value.after === 'hold' ? 'hold' : 'repeat'),
  set: value => setPlayback({ after: value as StagePlayback['after'] }),
})
const rallies = computed(() =>
  props.playable.map(rally => ({
    value: rally.id,
    label: `第 ${rally.display_set_number} 局 第 ${rally.display_ordinal} 球`,
  })),
)
const from = ref('')
watch(from, id => id && startFrom(id))

const sets = computed(() =>
  props.sheets.map(sheet => ({ value: String(sheet.setNumber), label: `${sheet.setNumber}` })),
)
const flowSet = computed({
  get: () =>
    String((next.value.kind === 'flow' ? next.value.setNumber : null) ?? sets.value.at(-1)?.value),
  set: value => {
    setNumber.value = Number(value)
    choose({ kind: 'flow', setNumber: Number(value) })
  },
})
const reel = computed({
  get: () => (reelSet.value === null ? 'all' : String(reelSet.value)),
  set: value => {
    reelSet.value = value === 'all' ? null : Number(value)
    if (next.value.kind === 'reel') choose({ ...next.value, setNumber: reelSet.value })
  },
})

const PANES = computed(() => [
  { value: 'live', label: props.live ? '直播' : '整場回放' },
  { value: 'teams', label: '兩隊比較' },
  { value: 'sets', label: '局數比分' },
  { value: 'leaders', label: '得分排行' },
  ...rallies.value.toReversed(),
])
const paneOf = (value: string): StagePane =>
  value === 'live' || value === 'teams' || value === 'sets' || value === 'leaders'
    ? { kind: value }
    : { kind: 'rally', rallyId: value }
function half(side: 'left' | 'right') {
  return computed({
    get: () => {
      if (next.value.kind !== 'split') return ''
      const pane = next.value[side]
      return pane.kind === 'rally' ? pane.rallyId : pane.kind
    },
    set: value => {
      if (next.value.kind === 'split') choose({ ...next.value, [side]: paneOf(value) })
    },
  })
}
const left = half('left')
const right = half('right')
const plays = computed(
  () =>
    next.value.kind === 'rally' ||
    (next.value.kind === 'split' &&
      (next.value.left.kind === 'rally' || next.value.right.kind === 'rally')) ||
    (next.value.kind === 'live' && !props.live),
)
</script>

<template>
  <div class="settings" aria-label="這個畫面的設定">
    <template v-if="next.kind === 'live' && live">
      <label
        ><span>新的一球分析好就回放</span
        ><UiSwitch
          :model-value="link.cue.value.autoReplay"
          aria-label="自動回放"
          @update:model-value="setAutoReplay($event)"
      /></label>
    </template>
    <template v-else-if="next.kind === 'live'">
      <div>
        <span>從這球開始</span
        ><UiSelect
          v-model="from"
          :options="rallies"
          placeholder="接著播"
          aria-label="從哪一球開始"
        />
      </div>
      <div>
        <span>播到最後一球</span
        ><UiTabs
          v-model="matchEnd"
          as="filter"
          fill
          :options="[
            { value: 'loop', label: '從頭再播' },
            { value: 'stop', label: '停住' },
          ]"
          aria-label="播完最後一球"
        />
      </div>
    </template>
    <template v-else-if="next.kind === 'split'">
      <div>
        <span>左邊</span><UiSelect v-model="left" :options="PANES" aria-label="左邊放什麼" />
      </div>
      <div>
        <span>右邊</span><UiSelect v-model="right" :options="PANES" aria-label="右邊放什麼" />
      </div>
    </template>
    <div v-else-if="next.kind === 'flow' && sets.length > 1">
      <span>第幾局</span
      ><UiTabs v-model="flowSet" as="filter" fill :options="sets" aria-label="第幾局" />
    </div>
    <div v-else-if="next.kind === 'reel' && sets.length > 1">
      <span>第幾局</span
      ><UiTabs
        v-model="reel"
        as="filter"
        fill
        :options="[{ value: 'all', label: '全場' }, ...sets]"
        aria-label="集錦取哪一局"
      />
    </div>
    <div v-if="next.kind === 'split' && plays">
      <span>回放播完</span
      ><UiTabs
        v-model="splitAfter"
        as="filter"
        fill
        :options="[
          { value: 'repeat', label: '重播' },
          { value: 'hold', label: '停住' },
        ]"
        aria-label="回放播完"
      />
    </div>
    <div v-if="next.kind === 'rally' || next.kind === 'reel'">
      <span>播完後</span
      ><UiTabs
        v-model="after"
        as="filter"
        fill
        :options="[
          { value: 'repeat', label: '重播' },
          { value: 'match', label: live ? '回直播' : '回比賽' },
          { value: 'hold', label: '停住' },
        ]"
        aria-label="播完後"
      />
    </div>
    <div v-if="plays">
      <span>速度</span
      ><UiTabs v-model="rate" as="filter" fill :options="RATES" aria-label="播放速度" />
    </div>
  </div>
</template>

<style scoped>
.settings {
  display: grid;
  gap: 6px;
}
.settings > * {
  min-height: 34px;
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr);
  align-items: center;
  gap: var(--s2);
  font-size: var(--text-sm);
}
.settings > label {
  grid-template-columns: minmax(0, 1fr) auto;
  cursor: pointer;
}
.settings span {
  color: var(--text-2);
}
</style>
