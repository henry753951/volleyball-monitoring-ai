<script setup lang="ts">
import { ArrowLeftRight, Check, Ellipsis, Pencil, Trash2 } from 'lucide-vue-next'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { CoachDraft, CoachRally, CoachTeam } from '~/lib/coach/coachDomain'
import type { TeamColors } from '~/lib/stage/stageLink'
import { useAnnotationWorkstationService } from '~/services/annotation-workstation/annotation-workstation.service'
import type { PointCheck } from '~/utils/annotate/pointCheck'
import type { PointReason } from '~/utils/replay/pointReason'
import { POINT_WORDS } from '~/utils/replay/pointPlay'
import type { PointKind, RallyStory } from '~/utils/match/rallyStory'
import { inkOn } from '~/lib/match/shirtColors'
import { segmentStartCaptureTimeUs } from '~/utils/annotate/rallyDisplayOrder'
import { doubtOf, doubtsOf } from '~/utils/annotate/rallyReview'

/**
 * The score sheet: one line for each rally, and the number of the team that scored stands on its
 * colour. The first team is always the first column, wherever it stands on the court.
 */
const props = defineProps<{
  teams: CoachTeam[]
  colors: TeamColors
  rallies: CoachRally[]
  drafts: CoachDraft[]
  sets: Array<{
    set_number: number
    winning_team_id: string | null
    winning_rally_id: string | null
  }>
  selectedRallyId: string | null
  /** How each point was made and by whom. */
  stories: ReadonlyMap<string, RallyStory>
  reasons: ReadonlyMap<string, PointReason>
  checks: ReadonlyMap<string, PointCheck>
  /** How far the score has been worked out, while the match is on. */
  scoreNote?: string | null
  /** Rallies whose winning hit has no name yet, with the time of that hit in the clip. */
  unnamed: ReadonlyMap<string, string>
}>()
const emit = defineEmits<{ scorer: [value: { rally: CoachRally; atUs: string }] }>()
type Who = 'home' | 'away'
interface Row {
  id: string
  set: number
  ordinal: number
  at: bigint | null
  rally: CoachRally | null
  draft: CoachDraft | null
  who: Who | null
  home: number
  away: number
  leftTeamId: string | null
}

const workstation = useAnnotationWorkstationService()
if (!workstation.segments || !workstation.timeline)
  throw new Error('The score sheet needs the segment and timeline services')
const { segments, timeline, actions } = workstation
const nextSet = actions.state('segment.start-next-set')
const reopenSet = actions.state('segment.reopen-last-set')
const swapSides = actions.state('segment.swap-rally-sides')

const home = computed(() => props.teams[0] ?? null)
const away = computed(() => props.teams[1] ?? null)
const nameOf = (team: CoachTeam | null) => team?.shortName || team?.name || '—'
const teamName = (id: string | null) => nameOf(props.teams.find(team => team.id === id) ?? null)

function rowOf(item: CoachRally | CoachDraft, rally: CoachRally | null, draft: CoachDraft | null) {
  const source = rally ? rally.submission : draft!
  const leftIsHome = source.left_team_id !== away.value?.id
  const [left, right] = [item.left_score_after ?? 0, item.right_score_after ?? 0]
  const side = source.scoring_court_side
  const winner =
    item.scoring_team_id ??
    (side === 'left' ? source.left_team_id : side === 'right' ? source.right_team_id : null)
  return {
    id: item.id,
    set: item.display_set_number,
    ordinal: item.display_ordinal,
    at: segmentStartCaptureTimeUs(source),
    rally,
    draft,
    who: !winner ? null : winner === home.value?.id ? 'home' : 'away',
    home: leftIsHome ? left : right,
    away: leftIsHome ? right : left,
    leftTeamId: source.left_team_id ?? null,
  } satisfies Row
}
const rows = computed(() => {
  const byId = new Map<string, Row>()
  for (const rally of props.rallies) byId.set(rally.id, rowOf(rally, rally, null))
  for (const draft of props.drafts) byId.set(draft.id, rowOf(draft, null, draft))
  return [...byId.values()].toSorted(
    (a, b) =>
      a.set - b.set ||
      (a.at !== null && b.at !== null && a.at !== b.at
        ? a.at < b.at
          ? -1
          : 1
        : a.ordinal - b.ordinal),
  )
})
/** Where the teams have changed sides since the rally before. */
const swapped = computed(
  () =>
    new Set(
      rows.value.flatMap((row, index) => {
        const before = rows.value[index - 1]
        return before?.leftTeamId && row.leftTeamId && before.leftTeamId !== row.leftTeamId
          ? [row.id]
          : []
      }),
    ),
)
const wins = computed(() => ({
  home: props.sets.filter(set => set.winning_team_id === home.value?.id).length,
  away: props.sets.filter(set => set.winning_team_id === away.value?.id).length,
}))
const current = computed(
  () => rows.value.find(row => row.id === props.selectedRallyId) ?? rows.value.at(-1) ?? null,
)

const doubts = computed(() => doubtsOf(props.rallies, props.checks))
const pauses = computed(
  () =>
    new Map(
      props.rallies.flatMap(rally =>
        rally.not_played ? [[rally.id, doubtOf(rally)] as const] : [],
      ),
    ),
)
const openDoubt = (id: string) => doubts.value.get(id) ?? pauses.value.get(id) ?? null
type Filter = 'all' | 'doubt' | 'scorer' | 'pause'
const filter = ref<Filter>('all')
const filters = computed(() =>
  [
    { key: 'all' as const, label: '全部', count: null },
    { key: 'doubt' as const, label: '不確定', count: doubts.value.size },
    { key: 'scorer' as const, label: '缺人名', count: props.unnamed.size },
    { key: 'pause' as const, label: '不算分', count: pauses.value.size },
  ].filter(item => item.count !== 0),
)
watch(filters, next => {
  if (!next.some(item => item.key === filter.value)) filter.value = 'all'
})
const groups = computed(() => {
  const shown = rows.value.filter(
    row =>
      filter.value === 'all' ||
      row.id === props.selectedRallyId ||
      { doubt: doubts.value, scorer: props.unnamed, pause: pauses.value }[filter.value].has(row.id),
  )
  return [...new Set(shown.map(row => row.set))].map(set => {
    const own = shown.filter(row => row.set === set)
    const last = rows.value.findLast(row => row.set === set)!
    const result = props.sets.find(item => item.set_number === set)
    return {
      set,
      rows: own,
      last,
      won: result?.winning_team_id ?? null,
    }
  })
})
const lastWonSet = computed(() =>
  Math.max(0, ...props.sets.filter(set => set.winning_team_id).map(set => set.set_number)),
)

function state(row: Row) {
  if (row.draft)
    return row.draft.active_submission_id
      ? '修正版草稿'
      : row.draft.annotation_status === 'ready'
        ? '待送出'
        : '標記中'
  const rally = row.rally!
  const running: Record<string, string> = {
    idle: '等待重新分析',
    failed: '處理失敗',
    clip_queued: '剪片中',
    clipping: '剪片中',
    ai_queued: '排隊中',
    ai_processing: 'AI 分析中',
    artifact_ingesting: '回傳結果中',
  }
  return rally.submission.analysis?.status === 'completed'
    ? null
    : (running[rally.processing_status] ?? '處理中')
}
const HOW: Record<PointKind, string> = {
  ...POINT_WORDS,
  spike: '殺球',
  point: '',
  unknown: '',
}
function what(row: Row) {
  const now = state(row) ?? openDoubt(row.id)?.text
  if (now) return now
  if (pauses.value.has(row.id)) return '練習或空檔'
  const story = props.stories.get(row.id)
  if (!story) return ''
  return [HOW[story.kind], story.player && `${story.player.jersey} 號`].filter(Boolean).join(' ')
}
const nameFor = (row: Row) => (pauses.value.has(row.id) ? '不算分的片段' : `第 ${row.ordinal} 球`)
/** The row the menu speaks of. */
const chosen = computed(() => rows.value.find(row => row.id === props.selectedRallyId) ?? null)
function act(what: () => unknown) {
  more.value = false
  void what()
}

function choose(row: Row) {
  const scorerAt = props.unnamed.get(row.id)
  if (filter.value === 'scorer' && row.rally && scorerAt)
    return emit('scorer', { rally: row.rally, atUs: scorerAt })
  if (row.rally) timeline.selectRally(row.rally)
  else void timeline.selectHistorical(row.id, row.draft!.key_points[0]?.capture_time_us ?? '0')
}
const list = useTemplateRef<HTMLElement>('list')
watch(
  () => props.selectedRallyId,
  async id => {
    if (!id) return
    await nextTick()
    list.value?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' })
  },
)

const placing = shallowRef<{ row: Row; set: number } | null>(null)
const setNumbers = computed(() => [...new Set([1, ...props.sets.map(set => set.set_number)])])
const placedOrdinal = computed(() => {
  const { row, set } = placing.value ?? {}
  if (!row) return 1
  const before = rows.value.filter(
    other =>
      other.id !== row.id &&
      other.set === set &&
      (row.at !== null && other.at !== null ? other.at < row.at : other.ordinal < row.ordinal),
  )
  return before.length + 1
})
function savePlace() {
  const now = placing.value
  if (!now || segments.placementSaving.value) return
  void actions.execute('segment.update-placement', {
    ordinal: placedOrdinal.value,
    rallyId: now.row.id,
    setNumber: now.set,
  })
}
defineExpose({ closePlacement: () => (placing.value = null) })

const more = ref(false)
/** The menu speaks of the sides of the court, because that is how a set ends for the server. */
function endSet(who: Who) {
  const team = who === 'home' ? home.value : away.value
  return actions.execute(
    'segment.start-next-set',
    current.value?.leftTeamId === team?.id ? 'left' : 'right',
  )
}
</script>

<template>
  <aside
    class="sheet"
    aria-label="每一球的比分"
    :style="{
      '--home': colors.home,
      '--away': colors.away,
      '--home-ink': inkOn(colors.home),
      '--away-ink': inkOn(colors.away),
    }"
  >
    <header class="score">
      <p v-for="team in ['home', 'away'] as const" :key="team" :class="team">
        <span>{{ nameOf(team === 'home' ? home : away) }}</span>
        <small :aria-label="`贏 ${wins[team]} 局`">{{ wins[team] }}</small>
        <b>{{ current?.[team] ?? 0 }}</b>
      </p>
      <small v-if="scoreNote" class="note">{{ scoreNote }}</small>
    </header>

    <div class="bar">
      <div role="group" aria-label="顯示哪些球">
        <button
          v-for="item in filters"
          :key="item.key"
          type="button"
          :aria-pressed="filter === item.key"
          @click="filter = item.key"
        >
          {{ item.label }}<sup v-if="item.count">{{ item.count }}</sup>
        </button>
      </div>
      <UiPopover v-model:open="more" side="bottom" align="end" aria-label="這一球和這一局">
        <template #trigger
          ><UiIconButton label="更多"><Ellipsis :size="18" /></UiIconButton
        ></template>
        <div class="menu">
          <template v-if="chosen">
            <UiRow
              v-if="chosen.rally"
              button
              :title="`從${nameFor(chosen)}起左右對調`"
              :disabled="!swapSides.enabled"
              @click="act(() => actions.execute('segment.swap-rally-sides', chosen!.rally!))"
              ><template #trail><ArrowLeftRight :size="16" aria-hidden="true" /></template
            ></UiRow>
            <UiRow
              button
              :title="`${nameFor(chosen)}改到別局`"
              @click="act(() => (placing = { row: chosen!, set: chosen!.set }))"
              ><template #trail><Pencil :size="16" aria-hidden="true" /></template
            ></UiRow>
            <UiRow
              v-if="chosen.draft && !chosen.draft.active_submission_id"
              button
              title="刪除這份草稿"
              :disabled="segments.deletePending.value"
              @click="act(() => segments.requestDelete(chosen!.id, null))"
              ><template #trail><Trash2 :size="16" aria-hidden="true" /></template
            ></UiRow>
          </template>
          <UiRow
            v-for="who in ['home', 'away'] as const"
            :key="who"
            button
            :title="`到這球結束，${nameOf(who === 'home' ? home : away)} 贏這局`"
            :disabled="!nextSet.enabled"
            @click="act(() => endSet(who))"
          />
          <UiRow
            v-if="lastWonSet"
            button
            :title="`第 ${lastWonSet} 局還沒結束`"
            :disabled="!reopenSet.enabled"
            @click="act(() => actions.execute('segment.reopen-last-set'))"
          />
        </div>
      </UiPopover>
    </div>

    <UiScrollArea class="scroll">
      <div ref="list">
        <section v-for="group in groups" :key="group.set">
          <h3>
            <b :class="{ won: group.won && group.won === home?.id }">{{ group.last.home }}</b>
            <b :class="{ won: group.won && group.won === away?.id }">{{ group.last.away }}</b>
            <span>第 {{ group.set }} 局</span>
          </h3>
          <template v-for="row in group.rows" :key="row.id">
            <p v-if="swapped.has(row.id)" class="swap" role="separator">
              <ArrowLeftRight :size="13" aria-hidden="true" />換場
            </p>
            <div
              class="row"
              :class="[
                row.who ?? 'nobody',
                { doubt: doubts.has(row.id), pause: pauses.has(row.id) },
              ]"
            >
              <button
                type="button"
                class="main"
                :aria-current="row.id === selectedRallyId || undefined"
                :title="reasons.get(row.id)?.who"
                @click="choose(row)"
              >
                <template v-if="!pauses.has(row.id)"
                  ><b class="home">{{ row.home }}</b
                  ><b class="away">{{ row.away }}</b></template
                >
                <span>{{ what(row) }}</span>
                <small v-if="!pauses.has(row.id)" :aria-label="nameFor(row)">{{
                  row.ordinal
                }}</small>
              </button>
              <UiIconButton
                v-if="doubts.get(row.id)?.yes"
                class="yes"
                :label="`${nameFor(row)}：對`"
                :disabled="segments.pointPending.value !== null"
                @click="segments.setPoint(row.id, doubts.get(row.id)!.yes!)"
                ><Check :size="16"
              /></UiIconButton>
            </div>
          </template>
        </section>
        <p v-if="!rows.length" class="empty">還沒有球</p>
      </div>
    </UiScrollArea>

    <UiAnimatedModal
      :open="placing !== null"
      title="這球是第幾局"
      width="compact"
      @close="placing = null"
    >
      <form v-if="placing" class="placing" @submit.prevent="savePlace">
        <select
          aria-label="局數"
          :value="placing.set"
          @change="
            placing = { ...placing, set: Number(($event.target as HTMLSelectElement).value) }
          "
        >
          <option v-for="number in setNumbers" :key="number" :value="number">
            第 {{ number }} 局
          </option></select
        ><output aria-live="polite">第 {{ placedOrdinal }} 球</output>
      </form>
      <template #footer
        ><UiButton variant="ghost" @click="placing = null">取消</UiButton
        ><UiButton :disabled="segments.placementSaving.value" @click="savePlace">{{
          segments.placementSaving.value ? '儲存中' : '儲存'
        }}</UiButton></template
      >
    </UiAnimatedModal>
  </aside>
</template>

<style scoped>
.sheet {
  --cells: 42px 42px minmax(0, 1fr);
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  border-left: 1px solid var(--line);
  background: #121519;
  color: #edf1f4;
  font-size: 14px;
}
.score {
  padding: 10px 12px 8px;
}
.score p {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 28px 48px;
  align-items: center;
  height: 36px;
  margin: 0;
  padding-left: 10px;
  border-left: 4px solid var(--home);
}
.score p + p {
  margin-top: 3px;
}
.score .away {
  border-color: var(--away);
}
.score span {
  overflow: hidden;
  font-size: 16px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.score p small,
.score b,
.row b,
h3 b {
  font-family: var(--figures);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.score p small {
  color: #a3acb6;
  font-size: 16px;
}
.score b {
  font-size: 28px;
  font-weight: 720;
  line-height: 1;
  text-align: right;
}
.note {
  display: block;
  margin-top: 6px;
  color: #a3acb6;
  font-size: 12px;
}
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 6px;
  border-block: 1px solid #242a30;
}
.bar > div {
  display: flex;
  min-width: 0;
}
.sheet .bar [aria-pressed] {
  min-height: 40px;
  padding: 0 6px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: #a3acb6;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}
.sheet .bar [aria-pressed]:hover {
  color: #fff;
}
.sheet .bar [aria-pressed='true'] {
  border-color: #fff;
  color: #fff;
  font-weight: 650;
}
.bar sup {
  margin-left: 3px;
  font:
    600 11px var(--figures),
    sans-serif;
}
.menu {
  width: 270px;
}
.scroll {
  height: 100%;
  min-height: 0;
}
h3 {
  position: sticky;
  z-index: 2;
  top: 0;
  display: grid;
  grid-template-columns: var(--cells);
  align-items: center;
  height: 34px;
  margin: 0;
  padding: 0 12px;
  background: #1d2127;
  color: #a3acb6;
  font-size: 13px;
  font-weight: 500;
}
h3 b {
  font-size: 15px;
  font-weight: 550;
}
h3 b.won {
  color: #fff;
  font-weight: 750;
}
h3 span {
  padding-left: 12px;
}
.swap {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 5px 12px 5px 108px;
  color: #8a949f;
  font-size: 12px;
}
.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
}
.sheet .main {
  display: grid;
  grid-template-columns: var(--cells) auto;
  align-items: center;
  width: 100%;
  min-height: 38px;
  padding: 0 12px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.sheet .main:hover {
  background: #1a1e23;
}
.sheet .main[aria-current] {
  background: #2a3038;
}
.sheet .main:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
.row b {
  color: #7d8792;
  font-size: 16px;
  font-weight: 500;
  line-height: 30px;
}
/* The number that went up stands on the colour of its team. */
.row.home b.home {
  background: var(--home);
  color: var(--home-ink);
  font-weight: 750;
}
.row.away b.away {
  background: var(--away);
  color: var(--away-ink);
  font-weight: 750;
}
.main span {
  overflow: hidden;
  padding-left: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.main small {
  padding-left: 8px;
  color: #6f7a85;
  font:
    500 12px var(--figures),
    sans-serif;
}
.doubt .main span {
  color: #f0b95a;
}
.pause .main {
  min-height: 28px;
  color: #6f7a85;
  font-size: 12px;
}
.pause .main span {
  grid-column: 3;
}
.sheet .yes {
  align-self: center;
  width: 32px;
  min-width: 32px;
  height: 30px;
  min-height: 0;
  margin-right: 8px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: #f0b95a24;
  color: #f0b95a;
}
.sheet .yes:hover {
  background: #f0b95a;
  color: #17130a;
}
.empty {
  padding: 28px 20px;
  color: #a3acb6;
  text-align: center;
}
.placing {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px;
}
.placing select {
  height: 40px;
  padding: 0 10px;
  border: 1px solid #3a4148;
  border-radius: 6px;
  background: #171a1e;
  color: #f4f4f5;
  font-size: 15px;
}
</style>
