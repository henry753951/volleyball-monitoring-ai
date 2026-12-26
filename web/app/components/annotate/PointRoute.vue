<script setup lang="ts">
import { ArrowLeftRight, Check, Ellipsis, Pencil, Trash2, TriangleAlert } from 'lucide-vue-next'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { CoachDraft, CoachRally, CoachTeam } from '~/lib/coachDomain'
import type { TeamColors } from '~/lib/stageLink'
import { useAnnotationWorkstationService } from '~/services/annotation-workstation/annotation-workstation.service'
import type { PointCheck } from '~/utils/pointCheck'
import type { PointReason } from '~/utils/pointReason'
import { segmentStartCaptureTimeUs } from '~/utils/rallyDisplayOrder'
import { doubtOf, doubtsOf, pointSource, rallyName } from '~/utils/rallyReview'

/**
 * The way of the points, rally by rally: the line runs to the side of the team that scored. The
 * first team is always on the left, wherever it stands on the court.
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
  throw new Error('The point route needs the segment and timeline services')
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
const conflicts = computed(
  () => new Set(rows.value.flatMap(row => (check(row)?.state === 'conflict' ? [row.id] : []))),
)
const check = (row: Row) => (row.rally ? props.checks.get(row.id) : undefined)
type Filter = 'all' | 'doubt' | 'scorer' | 'pause'
const filter = ref<Filter>('all')
const filters = computed(() => [
  { key: 'all' as const, label: '全部', hint: undefined, count: rows.value.length },
  { key: 'doubt' as const, label: '不確定', hint: 'AI 不確定誰得分的球', count: doubts.value.size },
  {
    key: 'scorer' as const,
    label: '缺人名',
    hint: '得分的那一下還不知道是誰打的',
    count: props.unnamed.size,
  },
  {
    key: 'pause' as const,
    label: '不算分',
    hint: '像是練習或空檔的片段',
    count: pauses.value.size,
  },
])
watch(filters, next => {
  if (!next.find(item => item.key === filter.value)?.count) filter.value = 'all'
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
      winner: result?.winning_team_id
        ? { name: teamName(result.winning_team_id), rallyId: result.winning_rally_id }
        : null,
    }
  })
})
const lastWonSet = computed(() =>
  Math.max(0, ...props.sets.filter(set => set.winning_team_id).map(set => set.set_number)),
)

const WAY = { home: 10, middle: 23, away: 36 }
const x = (row: Row | undefined) => WAY[row?.who ?? 'middle']
/** Each row draws its part of the way: half to the one before, half to the one after. */
function way(list: Row[], index: number) {
  const here = x(list[index])
  const [before, after] = [list[index - 1], list[index + 1]]
  const up = before ? `M ${(x(before) + here) / 2} 0 L ${here} 50` : `M ${here} 50`
  return after ? `${up} L ${(here + x(after)) / 2} 100` : up
}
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
/** There is room for the short names only. */
const brief = (text: string | undefined) =>
  props.teams.reduce((all, team) => all?.replaceAll(team.name, nameOf(team)), text)
function why(row: Row) {
  return (
    state(row) ??
    openDoubt(row.id)?.short ??
    (pauses.value.has(row.id) ? '人確認過，不算分' : undefined) ??
    brief(props.reasons.get(row.id)?.short) ??
    pointSource(row.rally!)
  )
}
const nameFor = (row: Row) => (row.rally ? rallyName(row.rally) : `第 ${row.ordinal} 球`)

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
  more.value = false
  const team = who === 'home' ? home.value : away.value
  void actions.execute(
    'segment.start-next-set',
    current.value?.leftTeamId === team?.id ? 'left' : 'right',
  )
}
</script>

<template>
  <aside
    class="route"
    aria-label="每一球誰得分"
    :style="{ '--home': colors.home, '--away': colors.away }"
  >
    <header class="score">
      <span class="team home">{{ nameOf(home) }}</span>
      <p>
        <b>{{ current?.home ?? 0 }}</b
        ><i>:</i><b>{{ current?.away ?? 0 }}</b>
      </p>
      <span class="team away">{{ nameOf(away) }}</span>
      <small>第 {{ current?.set ?? 1 }} 局 · 局數 {{ wins.home }} : {{ wins.away }}</small>
      <small v-if="scoreNote" class="note">{{ scoreNote }}</small>
      <small v-if="doubts.size" class="note"
        >有 {{ doubts.size }} 球 AI 不確定，確認後比分才算準</small
      >
      <small v-else-if="rallies.length">比分沒有疑問</small>
    </header>

    <div class="bar">
      <div role="group" aria-label="顯示哪些球">
        <button
          v-for="item in filters"
          :key="item.key"
          type="button"
          :aria-pressed="filter === item.key"
          :title="item.hint"
          :disabled="!item.count"
          @click="filter = item.key"
        >
          {{ item.label }} {{ item.count }}
        </button>
      </div>
      <UiPopover v-model:open="more" side="bottom" align="end" aria-label="這一局">
        <template #trigger
          ><UiIconButton label="這一局"><Ellipsis :size="18" /></UiIconButton
        ></template>
        <div class="menu">
          <UiRow
            v-for="who in ['home', 'away'] as const"
            :key="who"
            button
            :title="`這局到這球結束，${nameOf(who === 'home' ? home : away)} 贏`"
            sub="下一球從 0:0 開始"
            :disabled="!nextSet.enabled"
            @click="endSet(who)"
          />
          <UiRow
            v-if="lastWonSet"
            button
            :title="`第 ${lastWonSet} 局還沒結束`"
            sub="拿掉這局的結束，後面的球接回同一局"
            :disabled="!reopenSet.enabled"
            @click="((more = false), actions.execute('segment.reopen-last-set'))"
          />
        </div>
      </UiPopover>
    </div>

    <UiScrollArea class="scroll">
      <div ref="list">
        <section v-for="group in groups" :key="group.set">
          <h3>
            <span>第 {{ group.set }} 局</span>
            <b>{{ group.last.home }} : {{ group.last.away }}</b>
            <span>{{ group.winner ? `${group.winner.name} 贏` : '' }}</span>
          </h3>
          <template v-for="(row, index) in group.rows" :key="row.id">
            <p v-if="swapped.has(row.id)" class="swap" role="separator">
              <ArrowLeftRight :size="13" aria-hidden="true" />換場，左邊是
              {{ teamName(row.leftTeamId) }}
            </p>
            <div
              class="row"
              :class="[
                row.who ?? 'nobody',
                { conflict: conflicts.has(row.id), chosen: row.id === selectedRallyId },
              ]"
            >
              <button
                type="button"
                class="main"
                :aria-current="row.id === selectedRallyId || undefined"
                @click="choose(row)"
              >
                <span class="point">
                  <strong
                    ><b :class="{ up: row.who === 'home' }">{{ row.home }}</b
                    ><i>:</i><b :class="{ up: row.who === 'away' }">{{ row.away }}</b></strong
                  >
                  <small :class="{ needs: doubts.has(row.id) }">{{ why(row) }}</small>
                </span>
                <span class="way" aria-hidden="true">
                  <svg viewBox="0 0 46 100" preserveAspectRatio="none">
                    <path :d="way(group.rows, index)" />
                  </svg>
                  <i :style="{ left: `${x(row)}px` }" />
                </span>
                <span class="other">
                  <span>{{ nameFor(row) }}</span>
                  <small v-if="check(row)?.state === 'conflict'" class="needs"
                    ><TriangleAlert :size="12" aria-hidden="true" />落點不一致</small
                  >
                  <small v-else-if="check(row)?.state === 'agree'"
                    ><Check :size="12" aria-hidden="true" />落點一致</small
                  >
                </span>
              </button>
              <UiIconButton
                v-if="row.rally && openDoubt(row.id)?.yes"
                class="yes"
                :label="`${nameFor(row)}：沒錯，就是這樣`"
                :disabled="segments.pointPending.value !== null"
                @click="segments.setPoint(row.id, openDoubt(row.id)!.yes!)"
                ><Check :size="16"
              /></UiIconButton>
              <div v-if="row.id === selectedRallyId" class="more">
                <template v-if="row.rally">
                  <p v-if="reasons.get(row.id)">{{ reasons.get(row.id)!.who }}</p>
                  <p v-if="reasons.get(row.id)?.how">{{ reasons.get(row.id)!.how }}</p>
                  <p v-if="check(row)" :class="{ needs: check(row)!.state === 'conflict' }">
                    {{ check(row)!.text }}
                  </p>
                </template>
                <div>
                  <UiButton
                    v-if="row.rally"
                    variant="ghost"
                    size="sm"
                    :disabled="!swapSides.enabled"
                    @click="actions.execute('segment.swap-rally-sides', row.rally)"
                    ><ArrowLeftRight :size="14" />從這球起左右對調</UiButton
                  >
                  <UiButton variant="ghost" size="sm" @click="placing = { row, set: row.set }"
                    ><Pencil :size="13" />改到別局</UiButton
                  >
                  <UiButton
                    v-if="row.draft && !row.draft.active_submission_id"
                    variant="ghost"
                    size="sm"
                    aria-label="刪除還沒送出的球"
                    :disabled="segments.deletePending.value"
                    @click="segments.requestDelete(row.id, null)"
                    ><Trash2 :size="13" />刪除</UiButton
                  >
                </div>
              </div>
            </div>
          </template>
        </section>
        <p v-if="!rows.length" class="empty">還沒有球。影片進來後，AI 找到的球會排在這裡。</p>
      </div>
    </UiScrollArea>

    <UiAnimatedModal
      :open="placing !== null"
      title="這球是第幾局"
      description="選好局數，第幾球會自動重算。"
      width="compact"
      @close="placing = null"
    >
      <form v-if="placing" class="placing" @submit.prevent="savePlace">
        <label
          >局數<select
            :value="placing.set"
            @change="
              placing = { ...placing, set: Number(($event.target as HTMLSelectElement).value) }
            "
          >
            <option v-for="number in setNumbers" :key="number" :value="number">
              第 {{ number }} 局
            </option>
          </select></label
        ><output aria-live="polite">會變成第 {{ placedOrdinal }} 球</output>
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
.route {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  border-left: 1px solid var(--line);
  background: #121519;
  color: #edf1f4;
  font-size: 13px;
}
small {
  color: #a3acb6;
  font-size: 12px;
}
.needs {
  color: #f0b95a;
}
.score {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 2px 14px;
  padding: 12px 12px 10px;
}
.score p {
  margin: 0;
  font:
    700 30px/1 var(--figures),
    sans-serif;
  font-variant-numeric: tabular-nums;
}
.score p i {
  margin: 0 8px;
  color: #69737d;
  font-style: normal;
}
.score small {
  grid-column: 1 / -1;
  text-align: center;
}
.team {
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.team.home {
  padding-right: 8px;
  border-right: 4px solid var(--home);
  text-align: right;
}
.team.away {
  padding-left: 8px;
  border-left: 4px solid var(--away);
}
.score .note {
  color: #f0b95a;
}
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  border-block: 1px solid #242a30;
}
.bar > div {
  display: flex;
  min-width: 0;
}
.route .bar button {
  min-height: 32px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #aab2bb;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}
.route .bar button[aria-pressed='true'] {
  background: #2c3239;
  color: #fff;
  font-weight: 650;
}
.route .bar button:disabled {
  opacity: 0.45;
  cursor: default;
}
.menu {
  width: 290px;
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
  grid-template-columns: 1fr auto 1fr;
  margin: 0;
  padding: 7px 12px;
  background: #1a1e23;
  font-size: 13px;
  font-weight: 600;
}
h3 b {
  font-variant-numeric: tabular-nums;
}
h3 span:last-child {
  color: #a3acb6;
  text-align: right;
}
.swap {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  padding: 5px;
  background: #1a1e23;
  color: #a3acb6;
  font-size: 12px;
}
.row {
  --side: #7d8794;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
}
.route .yes {
  align-self: center;
  width: 34px;
  min-width: 34px;
  height: 34px;
  margin-right: 6px;
  border: 1px solid #f0b95a80;
  border-radius: 6px;
  background: transparent;
  color: #f0b95a;
}
.route .yes:hover {
  background: #f0b95a;
  color: #17130a;
}
.more {
  grid-column: 1 / -1;
}
.row.home {
  --side: var(--home);
}
.row.away {
  --side: var(--away);
}
.row.chosen {
  background: #242a31;
}
.route .main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 46px minmax(0, 1fr);
  width: 100%;
  min-height: 48px;
  padding: 0 10px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.route .main:hover {
  background: #1d2228;
}
.route .main:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
.point,
.other {
  display: grid;
  align-content: center;
  grid-row: 1;
  min-width: 0;
  padding: 5px 4px;
}
/* What happened stands on the side of the team that scored. */
.point {
  grid-column: 1;
  text-align: right;
}
.other {
  grid-column: 3;
  color: #a3acb6;
  text-align: left;
}
.away .point {
  grid-column: 3;
  text-align: left;
}
.away .other {
  grid-column: 1;
  text-align: right;
}
.point small,
.other > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.other small {
  display: flex;
  align-items: center;
  gap: 3px;
}
.other small svg {
  flex: none;
}
.away .other small {
  justify-content: flex-end;
}
.point strong {
  font:
    500 16px/1.25 var(--figures),
    sans-serif;
  font-variant-numeric: tabular-nums;
}
.point strong i {
  margin: 0 3px;
  color: #69737d;
  font-style: normal;
}
.point strong b {
  color: #98a2ad;
  font-weight: 500;
}
.point strong b.up {
  color: #fff;
  font-weight: 750;
}
.way {
  position: relative;
  grid-row: 1;
  grid-column: 2;
}
.way svg {
  position: absolute;
  inset: 0;
  width: 46px;
  height: 100%;
}
.way path {
  fill: none;
  stroke: #56606b;
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.way i {
  position: absolute;
  top: 50%;
  width: 13px;
  height: 13px;
  border: 2px solid #121519;
  border-radius: 50%;
  background: var(--side);
  box-shadow: 0 0 0 1px #ffffff40;
  transform: translate(-50%, -50%);
}
.nobody .way i {
  background: #121519;
  box-shadow: 0 0 0 2px #7d8794;
}
.conflict .way i {
  box-shadow: 0 0 0 3px #f0b95a;
}
.more {
  display: grid;
  gap: 3px;
  padding: 2px 14px 8px;
  color: #cdd4db;
  line-height: 1.5;
}
.more p {
  margin: 0;
}
.more .needs {
  color: #f0b95a;
}
.more div {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  margin-left: -10px;
}
.empty {
  padding: 28px 20px;
  color: #a3acb6;
  text-align: center;
}
.placing {
  display: grid;
  gap: 12px;
  padding: 18px;
}
.placing label {
  display: grid;
  gap: 6px;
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
