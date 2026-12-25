<script setup lang="ts">
import {
  ArrowLeftRight,
  Check,
  CircleHelp,
  Ellipsis,
  Pencil,
  Trash2,
  Trophy,
} from 'lucide-vue-next'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { CoachDraft, CoachRally, CoachTeam } from '~/lib/coachDomain'
import { annotationOutcomeLabel } from '~/utils/annotationOutcome'
import { pointSource, rallyName, reviewReasons } from '~/utils/rallyReview'
import { segmentStartCaptureTimeUs } from '~/utils/rallyDisplayOrder'
import { useAnnotationWorkstationService } from '~/services/annotation-workstation/annotation-workstation.service'

type SegmentListItem =
  | {
      kind: 'draft'
      id: string
      setNumber: number
      effectiveSetNumber: number
      ordinal: number
      startCaptureTimeUs: bigint | null
      draft: CoachDraft
    }
  | {
      kind: 'rally'
      id: string
      setNumber: number
      effectiveSetNumber: number
      ordinal: number
      startCaptureTimeUs: bigint | null
      rally: CoachRally
    }

const props = defineProps<{
  tab: 'match' | 'mapping' | 'analysis'
  mappingAvailable: boolean
  analysisAvailable: boolean
  matchId: string
  leftTeam: CoachTeam | null
  rightTeam: CoachTeam | null
  currentLeftTeam: CoachTeam | null
  currentRightTeam: CoachTeam | null
  leftSetWins: number
  rightSetWins: number
  setNumber: number
  setResults?: Array<{
    id: string
    set_number: number
    winning_team_id: string | null
    winning_rally_id: string | null
    status?: string
  }>
  rallyOrdinal: number | string
  leftTeamId: string | null
  rightTeamId: string | null
  contextRallyId: string | null
  drafts: CoachDraft[]
  rallies: CoachRally[]
  selectedRallyId: string | null
  displayedRallyId: string | null
  displayedOutcomeLabel: string | null
  displayedOutcomeSide: 'left' | 'right' | null
  analysisRunId: string | null
  teams: CoachTeam[]
  formatRallyDuration: (rally: CoachRally) => string
  setNumbers: number[]
  /** Who follows the side changes. */
  sidesBy?: 'default' | 'person'
  /** How far the score has been worked out, while the match is on. */
  scoreNote?: string | null
}>()

const emit = defineEmits<{
  'update:tab': [tab: 'match' | 'mapping' | 'analysis']
  'select-track': [selection: { trackId: number; rallyId: string; firstFrameIndex: string }]
}>()
const workstation = useAnnotationWorkstationService()
if (!workstation.segments || !workstation.timeline)
  throw new Error('Match inspector requires segment and timeline workstation services')
const segments = workstation.segments
const timeline = workstation.timeline
const placementSaving = segments.placementSaving
const sideSwapPending = segments.sideSwapPending
const sideSwapTarget = segments.sideSwapTarget
const nextSetState = workstation.actions.state('segment.start-next-set')
const reopenLastSetState = workstation.actions.state('segment.reopen-last-set')
const swapCurrentSidesState = workstation.actions.state('segment.swap-current-sides')
const swapRallySidesState = workstation.actions.state('segment.swap-rally-sides')
const total = computed(
  () => new Set([...props.drafts.map(item => item.id), ...props.rallies.map(item => item.id)]).size,
)
const correctionDraftIds = computed(
  () => new Set(props.drafts.filter(draft => draft.active_submission_id).map(draft => draft.id)),
)
const resettableRallies = computed(() =>
  props.rallies.filter(
    rally =>
      rally.submission.analysis?.status === 'completed' && !correctionDraftIds.value.has(rally.id),
  ),
)
const placementOpen = ref(false)
const placementRallyId = ref<string | null>(null)
const placementSetNumber = ref(1)

function compareSegmentCaptureOrder(left: SegmentListItem, right: SegmentListItem): number {
  if (
    left.startCaptureTimeUs !== null &&
    right.startCaptureTimeUs !== null &&
    left.startCaptureTimeUs !== right.startCaptureTimeUs
  ) {
    return left.startCaptureTimeUs < right.startCaptureTimeUs ? -1 : 1
  }
  if (left.startCaptureTimeUs !== null && right.startCaptureTimeUs === null) return -1
  if (left.startCaptureTimeUs === null && right.startCaptureTimeUs !== null) return 1
  if (left.ordinal !== right.ordinal) return left.ordinal - right.ordinal
  return left.id.localeCompare(right.id)
}
const displayedSetNumber = computed(() => props.setNumber)
const segmentItems = computed<SegmentListItem[]>(() => {
  const itemsById = new Map<string, SegmentListItem>()
  for (const rally of props.rallies) {
    const setNumber = rally.display_set_number
    itemsById.set(rally.id, {
      id: rally.id,
      kind: 'rally' as const,
      ordinal: rally.display_ordinal,
      rally,
      setNumber,
      effectiveSetNumber: setNumber,
      startCaptureTimeUs: segmentStartCaptureTimeUs(rally.submission),
    })
  }
  for (const draft of props.drafts) {
    const setNumber = draft.display_set_number
    itemsById.set(draft.id, {
      draft,
      id: draft.id,
      kind: 'draft' as const,
      ordinal: draft.display_ordinal,
      setNumber,
      effectiveSetNumber: setNumber,
      startCaptureTimeUs: segmentStartCaptureTimeUs(draft),
    })
  }
  return [...itemsById.values()]
})
const placementOrdinal = computed(() => {
  const rallyId = placementRallyId.value
  if (!rallyId) return 1
  const ordered = segmentItems.value
    .filter(item => item.id === rallyId || item.setNumber === placementSetNumber.value)
    .map(item => (item.id === rallyId ? { ...item, setNumber: placementSetNumber.value } : item))
    .sort(compareSegmentCaptureOrder)
  const index = ordered.findIndex(item => item.id === rallyId)
  return index < 0 ? 1 : index + 1
})
const sortedSegmentItems = computed(() =>
  [...segmentItems.value].sort(
    (left, right) =>
      left.effectiveSetNumber - right.effectiveSetNumber || compareSegmentCaptureOrder(left, right),
  ),
)
function segmentSideIds(item: SegmentListItem) {
  const source = item.kind === 'draft' ? item.draft : item.rally.submission
  return {
    left: source.left_team_id ?? props.leftTeamId,
    right: source.right_team_id ?? props.rightTeamId,
  }
}
const sideSwapBoundaryIds = computed(() => {
  const boundaryIds = new Set<string>()
  let previousSideOrder: string | null = null
  for (const item of sortedSegmentItems.value) {
    const sides = segmentSideIds(item)
    if (!sides.left || !sides.right) continue
    const sideOrder = `${sides.left}:${sides.right}`
    if (previousSideOrder && previousSideOrder !== sideOrder) boundaryIds.add(item.id)
    previousSideOrder = sideOrder
  }
  return boundaryIds
})
const segmentScores = computed(() => {
  const scores = new Map<string, { left: number; right: number }>()
  for (const item of sortedSegmentItems.value) {
    const source = item.kind === 'draft' ? item.draft : item.rally
    scores.set(item.id, {
      left: source.left_score_after ?? 0,
      right: source.right_score_after ?? 0,
    })
  }
  return scores
})
const displayedScore = computed(() => {
  const contextScore = props.contextRallyId ? segmentScores.value.get(props.contextRallyId) : null
  if (contextScore) return contextScore
  const selectedScore = props.selectedRallyId
    ? segmentScores.value.get(props.selectedRallyId)
    : null
  if (selectedScore) return selectedScore
  const currentSetItems = sortedSegmentItems.value.filter(
    item => item.effectiveSetNumber === displayedSetNumber.value,
  )
  return (
    (currentSetItems.length ? segmentScores.value.get(currentSetItems.at(-1)?.id ?? '') : null) ?? {
      left: 0,
      right: 0,
    }
  )
})
const actionLeftTeam = computed(
  () =>
    props.teams.find(team => team.id === sideSwapTarget?.value?.expectedLeftTeamId) ??
    props.currentLeftTeam,
)
const actionRightTeam = computed(
  () =>
    props.teams.find(team => team.id === sideSwapTarget?.value?.expectedRightTeamId) ??
    props.currentRightTeam,
)
const winningTeamBySet = computed(
  () =>
    new Map(
      (props.setResults ?? [])
        .filter(set => Boolean(set.winning_team_id))
        .map(set => [set.set_number, set.winning_team_id] as const),
    ),
)
function winningTeamLabel(setNumber: number) {
  const winnerId = winningTeamBySet.value.get(setNumber)
  if (!winnerId) return null
  return teamLabel(props.teams.find(team => team.id === winnerId) ?? null, '隊伍')
}
const latestWinnerSetNumber = computed(() => {
  const setNumbers = [...winningTeamBySet.value.entries()]
    .filter(([, winningTeamId]) => Boolean(winningTeamId))
    .map(([setNumber]) => setNumber)
  return setNumbers.length ? Math.max(...setNumbers) : null
})
const groups = computed(() => {
  const grouped = new Map<number, SegmentListItem[]>()
  for (const item of sortedSegmentItems.value)
    grouped.set(item.effectiveSetNumber, [...(grouped.get(item.effectiveSetNumber) ?? []), item])
  return [...grouped.entries()].map(([number, setItems]) => {
    const latestScore = segmentScores.value.get(setItems.at(-1)?.id ?? '') ?? {
      left: 0,
      right: 0,
    }
    return {
      items: setItems,
      leftScore: latestScore.left,
      number,
      rightScore: latestScore.right,
      setId:
        props.setResults?.find(set => set.set_number === number)?.id ??
        (setItems[0]?.kind === 'draft'
          ? setItems[0].draft.set_id
          : (setItems[0]?.rally.set_id ?? null)),
      winningRallyId:
        props.setResults?.find(set => set.set_number === number)?.winning_rally_id ?? null,
    }
  })
})

function openPlacement(item: SegmentListItem) {
  placementRallyId.value = item.id
  placementSetNumber.value = item.setNumber
  placementOpen.value = true
}
function savePlacement() {
  if (!placementRallyId.value || placementSaving.value) return
  void workstation.actions.execute('segment.update-placement', {
    ordinal: placementOrdinal.value,
    rallyId: placementRallyId.value,
    setNumber: placementSetNumber.value,
  })
}
function selectItem(item: SegmentListItem) {
  if (item.kind === 'draft')
    void timeline.selectHistorical(item.id, item.draft.key_points[0]?.capture_time_us ?? '0')
  else timeline.selectRally(item.rally)
}
function rallyStateLabel(rally: CoachRally) {
  if (rally.processing_status === 'idle') return '待重新分析'
  if (rally.processing_status === 'failed') return '處理失敗'
  if (rally.processing_status === 'clip_queued' || rally.processing_status === 'clipping')
    return '剪切中'
  if (rally.processing_status === 'ai_queued') return '等待 Worker'
  if (rally.processing_status === 'ai_processing') return 'AI 分析中'
  if (rally.processing_status === 'artifact_ingesting') return '回傳結果中'
  return rally.submission.analysis?.status === 'completed' ? '分析完成' : '處理中'
}
function segmentTeams(item: SegmentListItem) {
  const { left: leftTeamId, right: rightTeamId } = segmentSideIds(item)
  return {
    left: props.teams.find(team => team.id === leftTeamId) ?? null,
    right: props.teams.find(team => team.id === rightTeamId) ?? null,
  }
}
function teamLabel(team: CoachTeam | null, fallback: string) {
  return team?.shortName || team?.name || fallback
}
function segmentOutcomeLabel(item: SegmentListItem) {
  if (item.id === props.displayedRallyId) return props.displayedOutcomeLabel
  const source = item.kind === 'draft' ? item.draft : item.rally.submission
  const sides = segmentTeams(item)
  return annotationOutcomeLabel({
    scoreResolution: source.score_resolution,
    scoringCourtSide: source.scoring_court_side,
    scoringTeamId: source.scoring_team_id,
    teams: props.teams,
    leftLabel: teamLabel(sides.left, '左隊'),
    rightLabel: teamLabel(sides.right, '右隊'),
    scoringBasis: item.kind === 'rally' ? item.rally.scoring_basis : null,
  })
}
const reviews = computed(() => reviewReasons(props.rallies))
const onlyReview = ref(false)
watch(
  () => reviews.value.size,
  size => {
    if (!size) onlyReview.value = false
  },
)
const shownGroups = computed(() =>
  onlyReview.value
    ? groups.value.flatMap(group => {
        const items = group.items.filter(
          item => reviews.value.has(item.id) || item.id === props.selectedRallyId,
        )
        return items.length ? [{ ...group, items }] : []
      })
    : groups.value,
)
const winnerSide = (item: SegmentListItem) =>
  item.kind === 'draft' ? item.draft.scoring_court_side : item.rally.submission.scoring_court_side
function winnerLabel(item: SegmentListItem) {
  const side = winnerSide(item)
  if (side === 'left' || side === 'right') return teamLabel(segmentTeams(item)[side], '—')
  if (item.kind === 'rally' && item.rally.not_played) return '不算'
  return item.kind === 'rally' && item.rally.point_by_hand ? '沒人' : '未知'
}
const moreOpen = ref(false)
function menu(action: 'segment.swap-current-sides'): void
function menu(action: 'segment.start-next-set', side: 'left' | 'right'): void
function menu(
  action: 'segment.swap-current-sides' | 'segment.start-next-set',
  side?: 'left' | 'right',
) {
  moreOpen.value = false
  if (action === 'segment.start-next-set') void workstation.actions.execute(action, side!)
  else void workstation.actions.execute(action)
}

/* The AI tells the kits apart, not the names: only a person knows who began on the left. */
const SIDES_KEY = `vollyai-sides-confirmed:${props.matchId}`
const sidesConfirmed = ref(true)
onMounted(() => (sidesConfirmed.value = localStorage.getItem(SIDES_KEY) !== null))
const openingRally = computed(() => {
  const first = sortedSegmentItems.value[0]
  return first?.kind === 'rally' ? first.rally : null
})
const openingTeams = computed(() =>
  sortedSegmentItems.value[0]
    ? segmentTeams(sortedSegmentItems.value[0])
    : { left: props.currentLeftTeam, right: props.currentRightTeam },
)
const askSides = computed(
  () => !sidesConfirmed.value && props.sidesBy === 'default' && openingRally.value !== null,
)
function confirmSides() {
  sidesConfirmed.value = true
  localStorage.setItem(SIDES_KEY, '1')
}
function swapOpening() {
  if (openingRally.value)
    void workstation.actions.execute('segment.swap-rally-sides', openingRally.value)
}

const list = useTemplateRef<HTMLElement>('list')
watch(
  () => props.selectedRallyId,
  async id => {
    if (!id) return
    await nextTick()
    list.value?.querySelector('.segment-row.active')?.scrollIntoView?.({ block: 'nearest' })
  },
)
defineExpose({
  closePlacement: () => {
    placementOpen.value = false
  },
})
</script>

<template>
  <aside class="inspector">
    <div class="mode-switch">
      <button
        type="button"
        :class="{ active: tab === 'match' }"
        @click="emit('update:tab', 'match')"
      >
        每一球
      </button>
      <button
        type="button"
        :class="{ active: tab === 'mapping' }"
        :disabled="!mappingAvailable"
        :title="mappingAvailable ? '這球有哪些球員' : '先點一球'"
        @click="emit('update:tab', 'mapping')"
      >
        球員
      </button>
      <button
        type="button"
        :class="{ active: tab === 'analysis' }"
        :disabled="!analysisAvailable"
        :title="analysisAvailable ? '這球的每次擊球' : '先點一球'"
        @click="emit('update:tab', 'analysis')"
      >
        擊球
      </button>
    </div>
    <div v-if="tab === 'match'" class="match-inspector">
      <div class="score-summary">
        <div class="score-board">
          <span>{{ leftTeam?.shortName || leftTeam?.name || '左隊' }}</span>
          <b>{{ displayedScore.left }}<i>:</i>{{ displayedScore.right }}</b>
          <span>{{ rightTeam?.shortName || rightTeam?.name || '右隊' }}</span>
          <small>第 {{ displayedSetNumber }} 局 · 局數 {{ leftSetWins }}:{{ rightSetWins }}</small>
        </div>
        <p v-if="scoreNote" class="score-note">{{ scoreNote }}</p>
        <div class="court-side-row">
          <span
            >左邊 <b>{{ teamLabel(currentLeftTeam, '隊伍') }}</b> · 右邊
            <b>{{ teamLabel(currentRightTeam, '隊伍') }}</b></span
          >
          <small>{{ sidesBy === 'person' ? '換場由人決定' : '換場 AI 會自己判斷' }}</small>
        </div>
        <div v-if="askSides" class="ask-sides" role="status">
          <p>
            開場時左邊是
            <b>{{ teamLabel(openingTeams.left, '左隊') }}</b> 嗎？系統先照建立比賽的順序排，AI
            不認得隊名。
          </p>
          <div>
            <UiButton size="sm" @click="confirmSides">對</UiButton
            ><UiButton
              variant="secondary"
              size="sm"
              :disabled="!swapRallySidesState.enabled"
              @click="swapOpening"
              >反了，對調</UiButton
            >
          </div>
        </div>
      </div>
      <div class="segment-list-title">
        <div class="segment-filter" role="group" aria-label="顯示哪些球">
          <button type="button" :aria-pressed="!onlyReview" @click="onlyReview = false">
            全部 {{ total }}</button
          ><button
            type="button"
            :aria-pressed="onlyReview"
            :disabled="!reviews.size"
            @click="onlyReview = true"
          >
            要檢查 {{ reviews.size }}
          </button>
        </div>
        <UiPopover v-model:open="moreOpen" side="bottom" align="end" aria-label="整場的動作">
          <template #trigger
            ><UiIconButton label="整場的動作"><Ellipsis :size="18" /></UiIconButton
          ></template>
          <div class="match-menu">
            <small>{{ sideSwapTarget?.label ?? '從選取的球起' }}</small>
            <UiRow
              button
              :title="sideSwapPending ? '對調中' : '對調左右'"
              sub="從這球起，左右隊伍反過來"
              :disabled="!swapCurrentSidesState.enabled"
              @click="menu('segment.swap-current-sides')"
            />
            <UiRow
              v-for="side in ['left', 'right'] as const"
              :key="side"
              button
              :title="`這局到這球結束，${teamLabel(side === 'left' ? actionLeftTeam : actionRightTeam, '這隊')} 贏`"
              sub="下一球從 0:0 開始"
              :disabled="!nextSetState.enabled"
              @click="menu('segment.start-next-set', side)"
            />
            <UiRow
              v-if="resettableRallies.length"
              button
              :title="`清掉 ${resettableRallies.length} 球的分析`"
              sub="切點和擊球會留著，要再送出一次"
              :disabled="segments.deletePending.value"
              :aria-label="`批次刪除 ${resettableRallies.length} 個分析`"
              @click="((moreOpen = false), segments.requestBatchAnalysisReset(resettableRallies))"
            />
          </div>
        </UiPopover>
      </div>
      <UiScrollArea class="segment-scroll"
        ><div ref="list" class="segment-list">
          <section v-for="group in shownGroups" :key="group.number" class="set-group">
            <header class="set-divider">
              <span>第 {{ group.number }} 局</span
              ><b>{{ group.leftScore }} : {{ group.rightScore }}</b>
            </header>
            <template v-for="item in group.items" :key="item.id">
              <div
                v-if="sideSwapBoundaryIds.has(item.id)"
                class="side-swap-marker"
                role="separator"
                :aria-label="`第 ${item.ordinal} 球起換場`"
              >
                <span class="side-swap-marker__icon" aria-hidden="true"
                  ><ArrowLeftRight :size="12"
                /></span>
                <span class="side-swap-marker__copy">
                  <strong>第 {{ item.ordinal }} 球起換場</strong>
                  <small
                    >左側 {{ teamLabel(segmentTeams(item).left, '隊伍') }} · 右側
                    {{ teamLabel(segmentTeams(item).right, '隊伍') }}</small
                  >
                </span>
              </div>
              <div class="segment-row" :class="{ active: selectedRallyId === item.id }">
                <button type="button" class="segment-main" @click="selectItem(item)">
                  <span class="segment-heading">
                    <strong
                      ><i
                        aria-hidden="true"
                        :class="
                          item.kind === 'draft'
                            ? 'draft'
                            : {
                                failed: item.rally.processing_status === 'failed',
                                processing:
                                  item.rally.processing_status !== 'failed' &&
                                  item.rally.submission.analysis?.status !== 'completed',
                                mapped: item.rally.submission.analysis?.identity_mapping_completed,
                              }
                        "
                      />{{
                        item.kind === 'rally' ? rallyName(item.rally) : `第 ${item.ordinal} 球`
                      }}</strong
                    >
                    <span class="score-at-rally"
                      >{{ segmentScores.get(item.id)?.left ?? 0 }} :
                      {{ segmentScores.get(item.id)?.right ?? 0 }}</span
                    >
                    <span class="segment-winner" :class="winnerSide(item) ?? 'nobody'">{{
                      winnerLabel(item)
                    }}</span>
                  </span>
                  <span class="segment-meta">
                    <small v-if="item.kind === 'draft'"
                      >{{
                        item.draft.active_submission_id
                          ? '修正版草稿'
                          : item.draft.annotation_status === 'ready'
                            ? '待送出'
                            : '標記中'
                      }}
                      ·
                      {{
                        item.draft.key_points.filter(point => point.marker_kind === 'contact')
                          .length
                      }}
                      次擊球</small
                    >
                    <small v-else-if="reviews.has(item.id)" class="needs">{{
                      reviews.get(item.id)
                    }}</small>
                    <small v-else-if="rallyStateLabel(item.rally) !== '分析完成'">{{
                      rallyStateLabel(item.rally)
                    }}</small>
                    <small v-else
                      >{{ item.rally.submission.analysis?.contact_count ?? 0 }} 次擊球 ·
                      {{ formatRallyDuration(item.rally) }} · {{ pointSource(item.rally) }}</small
                    >
                    <span
                      v-if="item.kind === 'draft' && segmentOutcomeLabel(item)"
                      class="outcome-badge"
                      :class="{ unknown: segmentOutcomeLabel(item) === '得分未知' }"
                      ><CircleHelp
                        v-if="segmentOutcomeLabel(item) === '得分未知'"
                        :size="11"
                      /><Trophy v-else :size="11" />{{ segmentOutcomeLabel(item) }}</span
                    >
                  </span>
                </button>
                <div
                  v-if="selectedRallyId === item.id || item.kind === 'draft'"
                  class="segment-actions"
                >
                  <UiButton
                    v-if="item.kind === 'rally'"
                    variant="ghost"
                    size="sm"
                    aria-label="從這球起對調左右隊伍"
                    :disabled="!swapRallySidesState.enabled"
                    @click="workstation.actions.execute('segment.swap-rally-sides', item.rally)"
                    ><ArrowLeftRight :size="14" />從這球起左右對調</UiButton
                  >
                  <UiButton
                    variant="ghost"
                    size="sm"
                    aria-label="改到別局"
                    @click="openPlacement(item)"
                    ><Pencil :size="13" />改到別局</UiButton
                  >
                  <UiTooltip
                    v-if="
                      item.kind === 'draft' &&
                      !item.draft.active_submission_id &&
                      ['open', 'ready'].includes(item.draft.annotation_status.toLowerCase())
                    "
                    content="強制刪除未結束片段"
                    ><UiButton
                      variant="ghost"
                      size="icon-sm"
                      class="row-action row-action-danger"
                      aria-label="強制刪除未結束片段"
                      :disabled="segments.deletePending.value"
                      @click.stop="segments.requestDelete(item.id, null)"
                      ><Trash2 :size="13" /></UiButton
                  ></UiTooltip>
                </div>
              </div>
            </template>
            <div
              v-if="
                winningTeamLabel(group.number) && group.winningRallyId === group.items.at(-1)?.id
              "
              class="set-result-marker"
              role="status"
              :aria-label="`第 ${group.number} 局 ${winningTeamLabel(group.number)} 勝`"
            >
              <Trophy :size="13" aria-hidden="true" />
              <strong>第 {{ group.number }} 局 · {{ winningTeamLabel(group.number) }} 勝</strong>
              <small>下一球起新的一局</small>
              <UiTooltip v-if="group.number === latestWinnerSetNumber" content="刪除這個勝局標記">
                <UiButton
                  variant="ghost"
                  size="icon-sm"
                  class="set-result-marker__remove"
                  :disabled="!reopenLastSetState.enabled"
                  :title="reopenLastSetState.reason ?? '刪除這個勝局標記'"
                  :aria-label="`刪除第 ${group.number} 局勝局標記`"
                  @click="workstation.actions.execute('segment.reopen-last-set')"
                >
                  <Trash2 :size="12" aria-hidden="true" />
                </UiButton>
              </UiTooltip>
            </div>
          </section></div
      ></UiScrollArea>
    </div>
    <div v-else-if="tab === 'mapping'" class="mapping-inspector">
      <UiScrollArea class="mapping-scroll"
        ><div class="mapping-scroll-content">
          <AnnotationIdentityPanel
            :match-id="matchId"
            :analysis-run-id="analysisRunId"
            :left-team-id="leftTeamId"
            :right-team-id="rightTeamId"
            :teams="teams"
            @select-track="emit('select-track', $event)"
          /></div
      ></UiScrollArea>
    </div>
    <div v-else class="analysis-inspector">
      <UiScrollArea class="mapping-scroll"
        ><div class="mapping-scroll-content"><slot name="analysis" /></div
      ></UiScrollArea>
    </div>
    <UiAnimatedModal
      :open="placementOpen"
      title="這球是第幾局"
      description="選好局數，第幾球會自動重算。"
      width="compact"
      @close="placementOpen = false"
    >
      <form class="placement-form" @submit.prevent="savePlacement">
        <label
          ><span>局數</span
          ><select v-model.number="placementSetNumber">
            <option v-for="number in setNumbers" :key="number" :value="number">
              第 {{ number }} 局
            </option>
          </select></label
        ><output class="placement-order" aria-live="polite"
          ><span>會變成</span><strong>第 {{ placementOrdinal }} 球</strong></output
        >
      </form>
      <template #footer
        ><UiButton variant="ghost" @click="placementOpen = false">取消</UiButton
        ><UiButton :disabled="placementSaving" @click="savePlacement"
          ><Check :size="14" />{{ placementSaving ? '儲存中' : '儲存' }}</UiButton
        ></template
      >
    </UiAnimatedModal>
  </aside>
</template>

<style scoped>
.inspector {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-left: 1px solid var(--line);
  background: var(--surface-1);
  color: #f4f4f5;
  font-size: 0.77rem;
}
.inspector button {
  color: inherit;
  cursor: pointer;
}
.inspector button:disabled {
  cursor: not-allowed;
  opacity: 0.42;
}
.mode-switch {
  flex: none;
  display: grid;
  grid-template-columns: 1fr 1fr;
  margin: 10px 10px 0;
  border: 1px solid #27272a;
  border-radius: 8px;
  overflow: hidden;
  background: #111113;
}
.mode-switch button {
  min-height: 32px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 0.68rem;
}
.mode-switch button + button {
  border-left: 1px solid #27272a;
}
.mode-switch button.active {
  background: #27272a;
  color: #fafafa;
}
.match-inspector,
.mapping-inspector {
  min-height: 0;
  flex: 1;
}
.match-inspector {
  display: grid;
  grid-template-rows: auto 34px minmax(0, 1fr);
}
.score-summary {
  margin: 0 10px;
  padding-top: 10px;
  border-bottom: 1px solid var(--line);
}
.set-scoreline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 5px;
  color: #8f99a3;
  font-size: 0.58rem;
  font-weight: 650;
}
.set-scoreline b {
  color: #d7dce1;
  font-size: 0.6rem;
}
.score-board {
  min-height: 62px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto minmax(0, 1fr);
  align-items: center;
  gap: 7px;
  padding: 0 8px;
  font-variant-numeric: tabular-nums;
}
.score-board span {
  overflow: hidden;
  color: #aab2bb;
  font-size: 0.68rem;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.score-board span:last-child {
  text-align: right;
}
.score-board b {
  font-size: 1.55rem;
}
.score-board i {
  color: #69737d;
  font-style: normal;
}
.next-set-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 5px;
  border-top: 1px solid #282e34;
}
.next-set-actions button {
  min-height: 25px;
  padding: 2px 6px;
  border: 1px solid #343a40;
  border-radius: 6px;
  background: #181b1f;
  color: #aeb6be;
  font-size: 0.58rem;
}
.set-boundary-help {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0 8px 7px;
  color: #8f99a3;
  font-size: 0.55rem;
  line-height: 1.45;
}
.set-boundary-help__row {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  gap: 5px;
  align-items: baseline;
}
.set-boundary-help__row b {
  color: #e1e6eb;
  font-size: 0.56rem;
}
.segment-list-title {
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  color: #aab2bb;
  font-size: 0.65rem;
  font-weight: 700;
}
.segment-list-title b {
  min-width: 20px;
  padding: 2px 5px;
  border-radius: 999px;
  background: #293039;
  font-size: 0.6rem;
  text-align: center;
}
.segment-title-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.segment-title-actions :deep(button) {
  min-height: 25px;
  padding: 2px 6px;
  color: #c7cdd3;
  font-size: 0.58rem;
}
.segment-scroll,
.mapping-scroll {
  height: 100%;
  min-height: 0;
}
.segment-scroll {
  border-top: 1px solid #242a30;
}
.segment-list {
  padding: 0;
}
.segment-row {
  width: 100%;
  border: 0;
  border-bottom: 1px solid #242a30;
  border-radius: 0;
  background: transparent;
  font-size: 0.66rem;
  transition: background-color 140ms ease;
}
.segment-row:hover {
  background: #1b1f23;
}
.segment-row.active {
  background: #272b30;
}
.segment-row small {
  color: #77838e;
  font-size: 0.58rem;
  font-weight: 500;
}
.segment-row i {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: #4295d8;
}
.segment-row i.processing {
  background: #d5a331;
}
.segment-row i.mapped {
  background: #36b878;
}
.segment-row i.draft {
  background: #71717a;
}
.mapping-inspector,
.analysis-inspector {
  padding: 10px;
  overflow: hidden;
}
.mapping-scroll-content {
  padding-right: 10px;
  padding-bottom: 10px;
}
</style>
<style scoped>
.segment-row i.failed {
  background: #e16c74;
}
.mode-switch {
  grid-template-columns: repeat(3, 1fr);
}
.mode-switch button {
  font-size: 0.65rem;
}
.match-inspector,
.mapping-inspector,
.analysis-inspector {
  min-height: 0;
  flex: 1;
}
.mapping-inspector,
.analysis-inspector {
  overflow: hidden;
}
.set-scoreline {
  display: block;
  padding: 3px 5px;
}
.score-board {
  min-height: 64px;
}
.score-team {
  min-width: 0;
  display: grid;
  gap: 4px;
}
.score-team.left span {
  text-align: left;
}
.score-team.right span {
  text-align: right;
}
.score-team small {
  width: max-content;
  padding: 3px 6px;
  border-radius: 5px;
  background: #202328;
  color: #aeb5bc;
  font-size: 0.49rem;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.score-team.left small {
  justify-self: start;
}
.score-team.right small {
  justify-self: end;
}
.court-side-row {
  min-height: 38px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border-top: 1px solid #282e34;
  color: #8f99a3;
  font-size: 0.56rem;
}
.court-side-row > div {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.court-side-row b {
  color: #d7dce1;
  font-size: 0.58rem;
  white-space: nowrap;
}
.court-side-row button {
  min-height: 27px !important;
  padding: 3px 7px !important;
  font-size: 0.57rem;
}
.set-divider {
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  border-bottom: 1px solid #30363d;
  background: #171a1e;
  color: #b9c0c7;
  font-size: 0.61rem;
}
.set-divider b {
  color: #f1f3f5;
  font-variant-numeric: tabular-nums;
}
.side-swap-marker {
  min-height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-top: 1px solid #34505e;
  border-bottom: 1px solid #34505e;
  background: #152229;
  color: #a9cddd;
}
.side-swap-marker__icon {
  width: 22px;
  height: 22px;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  border: 1px solid #4b7b90;
  border-radius: 6px;
  background: #1b3541;
  color: #8dd1ed;
}
.side-swap-marker__copy {
  min-width: 0;
  display: grid;
  gap: 1px;
}
.side-swap-marker__copy strong {
  color: #d8f1fb;
  font-size: 0.62rem;
  font-weight: 750;
}
.side-swap-marker__copy small {
  overflow: hidden;
  color: #91b4c3 !important;
  font-size: 0.56rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.set-result-marker {
  min-height: 32px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-bottom: 1px solid #4c432b;
  background: #242018;
  color: #e5c978;
}
.set-result-marker strong {
  color: #f5e5ad;
  font-size: 0.6rem;
  font-weight: 750;
}
.set-result-marker small {
  margin-left: auto;
  color: #b6a36b !important;
  font-size: 0.54rem;
}
.set-result-marker__remove {
  flex: none;
  width: 24px !important;
  min-height: 24px !important;
  display: grid !important;
  place-items: center;
  margin-left: 2px;
  padding: 0 !important;
  border: 1px solid #66533a !important;
  border-radius: 5px !important;
  background: transparent !important;
  color: #f0d99a !important;
}
.set-result-marker__remove:hover:not(:disabled) {
  background: #3a3020 !important;
  color: #fff1bd !important;
}
.set-result-marker__remove:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
.segment-row {
  min-height: 82px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 36px;
  padding: 0;
}
.segment-main {
  min-width: 0;
  min-height: 81px;
  display: grid;
  align-content: center;
  gap: 5px;
  padding: 8px 8px 8px 10px;
  border: 0;
  background: transparent;
  text-align: left;
}
.segment-heading {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.segment-heading strong {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  color: #f1f3f5;
  font-size: 0.68rem;
}
.segment-row small {
  color: #929ba4;
  font-size: 0.6rem;
}
.segment-side-order {
  color: #c6ccd2 !important;
  white-space: normal;
  overflow-wrap: anywhere;
}
.segment-meta {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.segment-meta > small {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.score-at-rally {
  color: #d5dbe1;
  font-size: 0.65rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.outcome-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 5px;
  border: 1px solid #4a525a;
  border-radius: 5px;
  background: #22272c;
  color: #f1f3f5;
  font-size: 0.57rem;
  font-weight: 700;
  white-space: nowrap;
}
.outcome-badge.unknown {
  border-style: dashed;
  color: #c5cbd1;
}
.segment-actions {
  grid-row: 1 / 3;
  grid-column: 2;
  align-self: stretch;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  border-left: 1px solid #242a30;
}
.row-action {
  color: #aab2bb !important;
}
.row-action-danger {
  color: #e68b8b !important;
}
.placement-form {
  display: grid;
  gap: 12px;
  padding: 18px;
}
.placement-form label {
  display: grid;
  gap: 6px;
  color: #a8b0b8;
  font-size: 0.64rem;
}
.placement-form select {
  height: 36px;
  padding: 0 10px;
  border: 1px solid #3a4148;
  border-radius: 7px;
  outline: 0;
  background: #171a1e;
  color: #f4f4f5;
  font-size: 0.72rem;
}
.placement-form select:focus {
  border-color: #8b949e;
  box-shadow: 0 0 0 2px rgb(139 148 158 / 18%);
}
.placement-order {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 12px;
  padding: 11px 12px;
  border: 1px solid #30363d;
  border-radius: 8px;
  background: #14171a;
  color: #a8b0b8;
  text-align: left;
}
.placement-order > span {
  font-size: 0.62rem;
}
.placement-order > strong {
  color: #f4f4f5;
  font-size: 0.76rem;
}
.placement-order > small {
  grid-column: 1/-1;
  color: #858f99;
  font-size: 0.6rem;
  line-height: 1.45;
}
.match-inspector {
  grid-template-rows: auto auto minmax(0, 1fr);
}
.score-board {
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 2px 14px;
  padding: 4px 6px 8px;
}
.score-board span {
  color: #f1f3f5;
  font-size: 0.86rem;
}
.score-board span:last-of-type {
  text-align: left;
}
.score-board span:first-child {
  text-align: right;
}
.score-board b {
  font-size: 1.7rem;
  line-height: 1.1;
}
.score-board i {
  margin: 0 7px;
}
.score-board small {
  grid-column: 1 / -1;
  color: #a3acb6;
  font-size: 0.72rem;
  text-align: center;
}
.score-note {
  margin: 0;
  padding: 0 6px 8px;
  color: #e3b667;
  font-size: 0.74rem;
  text-align: center;
}
.court-side-row {
  min-height: 0;
  display: flex;
  justify-content: space-between;
  padding: 8px 6px;
  font-size: 0.74rem;
}
.court-side-row b {
  font-size: 0.74rem;
}
.court-side-row small {
  color: #a3acb6;
  font-size: 0.72rem;
}
.ask-sides {
  display: grid;
  gap: 8px;
  margin: 0 0 10px;
  padding: 10px;
  border-left: 3px solid #e0a13a;
  background: #2a2417;
  font-size: 0.78rem;
  line-height: 1.5;
}
.ask-sides p {
  margin: 0;
}
.ask-sides div {
  display: flex;
  gap: 8px;
}
.segment-list-title {
  height: auto;
  padding: 6px 10px;
}
.segment-filter {
  display: flex;
  gap: 4px;
}
.segment-filter button {
  min-height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #aab2bb;
  font-size: 0.76rem;
  font-weight: 650;
}
.segment-filter button[aria-pressed='true'] {
  background: #2c3239;
  color: #fff;
}
.match-menu {
  width: 270px;
}
.match-menu > small {
  padding: 0 12px;
  color: #a3acb6;
  font-size: 0.72rem;
}
.set-divider {
  position: sticky;
  z-index: 1;
  top: 0;
  font-size: 0.74rem;
}
.segment-row {
  min-height: 0;
  grid-template-columns: minmax(0, 1fr);
}
.segment-main {
  min-height: 48px;
  gap: 2px;
  padding: 6px 10px;
}
.segment-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 58px;
  gap: 10px;
}
.segment-heading strong {
  font-size: 0.8rem;
}
.score-at-rally {
  color: #aab2bb;
  font-size: 0.76rem;
}
.segment-winner {
  overflow: hidden;
  color: #f1f3f5;
  font-size: 0.78rem;
  font-weight: 700;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.segment-winner.nobody {
  color: #929ba4;
  font-weight: 500;
}
.segment-row small {
  font-size: 0.72rem;
}
.segment-row small.needs {
  color: #e8b45c;
}
.segment-actions {
  grid-row: auto;
  grid-column: 1;
  flex-direction: row;
  justify-content: flex-end;
  padding: 0 8px 6px;
  border-left: 0;
}
.mode-switch button {
  min-height: 36px;
  font-size: 0.78rem;
}
.side-swap-marker__copy strong,
.set-result-marker strong {
  font-size: 0.74rem;
}
.side-swap-marker__copy small,
.set-result-marker small {
  font-size: 0.7rem;
}
.ask-sides div button:first-child {
  color: #14181c;
}
.segment-actions button {
  font-size: 0.74rem;
}
</style>
