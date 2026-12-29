<script setup lang="ts">
import { Check, Download, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import type { CoachRally, CoachTeam, RallyPoint } from '~/lib/coach/coachDomain'
import { useAnnotationWorkstationService } from '~/services/annotation-workstation/annotation-workstation.service'
import { useEventListener } from '@vueuse/core'
import type { PointCheck } from '~/utils/annotate/pointCheck'
import type { PointReason } from '~/utils/replay/pointReason'
import { doubtAnswers, doubtOf, doubtsOf, nextToReview } from '~/utils/annotate/rallyReview'

/**
 * What a person can do with a rally the AI made. The AI cuts, judges and names by itself; marking by
 * hand is only for a rally that it missed.
 */
const props = defineProps<{
  rally: CoachRally | null
  rallies: readonly CoachRally[]
  teams: readonly CoachTeam[]
  /** Whether the landing of the ball fits the point. */
  checks: ReadonlyMap<string, PointCheck>
  reasons: ReadonlyMap<string, PointReason>
}>()
const emit = defineEmits<{
  manual: []
  look: [rally: CoachRally]
}>()
const workstation = useAnnotationWorkstationService()
if (!workstation.segments || !workstation.timeline)
  throw new Error('Review strip requires segment and timeline workstation services')
const { segments } = workstation
const doubts = computed(() => doubtsOf(props.rallies, props.checks))
const doubt = computed(() => {
  const { rally } = props
  if (!rally) return null
  return rally.not_played ? doubtOf(rally) : (doubts.value.get(rally.id) ?? null)
})
const next = computed(() => nextToReview(props.rallies, props.rally?.id ?? null, props.checks))
const teamName = (id: string) => {
  const team = props.teams.find(item => item.id === id)
  return team?.shortName || team?.name || '—'
}
/** With the names that the buttons beside it have. */
const why = computed(() =>
  props.teams.reduce(
    (text, team) => text.replaceAll(team.name, teamName(team.id)),
    props.reasons.get(props.rally?.id ?? '')?.short ?? '',
  ),
)
const answers = computed(() => {
  const { rally } = props
  if (!rally) return []
  const side = rally.submission.scoring_court_side
  const yes = side === 'left' || side === 'right' ? side : rally.not_played ? 'pause' : 'none'
  const order = ['home', 'away', 'none', 'pause']
  const placeOf = (point: RallyPoint) => {
    if (point === 'none' || point === 'pause') return order.indexOf(point)
    const team = rally.submission[point === 'left' ? 'left_team_id' : 'right_team_id']
    return team === props.teams[0]?.id ? 0 : 1
  }
  // Always in the same places, whichever is right and whoever stands on the left.
  return doubtAnswers(rally, doubt.value ?? { text: '', yes }, teamName).toSorted(
    (left, right) => placeOf(left.point) - placeOf(right.point),
  )
})
/** After a doubt is answered the next one comes by itself. */
async function answer(point: RallyPoint) {
  const { rally } = props
  if (!rally) return
  const wasDoubt = doubts.value.has(rally.id)
  const after = next.value
  const saved = await segments.setPoint(rally.id, point)
  // Whoever has opened another rally meanwhile stays there.
  if (saved && wasDoubt && after && after.id !== rally.id && props.rally?.id === rally.id)
    emit('look', after)
}
/* Before the shortcuts of the page, which have a use of their own for this key. */
useEventListener(
  'keydown',
  event => {
    const busy =
      document.querySelector('[data-hit-window], [data-court-editor]') ||
      (event.target instanceof HTMLElement &&
        event.target.closest('input, textarea, select, button, a, [role="dialog"]'))
    if (event.key !== 'Enter' || busy || !doubt.value?.yes || event.repeat) return
    event.preventDefault()
    event.stopImmediatePropagation()
    void answer(doubt.value.yes)
  },
  { capture: true },
)
const correction = workstation.actions.state('correction.create')
const download = workstation.actions.state('clip.download')
const more = ref(false)
function act(what: () => unknown) {
  more.value = false
  void what()
}
</script>

<template>
  <div class="review" aria-label="檢查這一球">
    <template v-if="rally">
      <div class="review__group" :class="{ doubt }" role="group" aria-label="誰得分">
        <p v-if="doubt" class="review__doubt" role="status">
          {{ doubt.ask?.question ?? doubt.text }}
        </p>
        <div class="choices">
          <button
            v-for="item in answers"
            :key="item.point"
            type="button"
            :class="{ yes: item.yes && doubt }"
            :aria-pressed="!doubt && item.yes"
            :title="item.yes && doubt ? '按 Enter 也可以' : undefined"
            :disabled="segments.pointPending.value !== null"
            @click="answer(item.point)"
          >
            <Check v-if="item.yes && doubt" :size="15" aria-hidden="true" />{{ item.label }}
          </button>
        </div>
        <small v-if="!doubt">{{ why }}</small>
      </div>
      <UiButton
        variant="ghost"
        class="review__delete"
        :disabled="segments.deletePending.value"
        @click="segments.requestDelete(rally.id, rally.submission.id)"
        ><Trash2 :size="16" />刪除這球</UiButton
      >
    </template>
    <p v-else class="review__what">
      <b>選一球</b>
    </p>
    <span class="review__space" />
    <UiButton v-if="next" @click="emit('look', next)"
      >下一個要確認<b class="review__count">{{ doubts.size }}</b></UiButton
    >
    <small v-else class="review__done">都確認過了</small>
    <UiPopover v-model:open="more" side="top" align="end" aria-label="更多">
      <template #trigger
        ><UiIconButton label="更多"><Ellipsis :size="20" /></UiIconButton
      ></template>
      <div class="review__menu">
        <UiRow button title="手動補一球" @click="act(() => emit('manual'))"
          ><template #trail><Plus :size="16" aria-hidden="true" /></template
        ></UiRow>
        <UiRow
          v-if="rally && correction.enabled"
          button
          title="整球重新標記"
          @click="act(() => workstation.actions.execute('correction.create'))"
          ><template #trail><Pencil :size="16" aria-hidden="true" /></template
        ></UiRow>
        <UiRow
          v-if="rally && download.enabled"
          button
          title="下載這球"
          @click="act(() => workstation.actions.execute('clip.download'))"
          ><template #trail><Download :size="16" aria-hidden="true" /></template
        ></UiRow>
        <UiRow
          button
          title="按鍵設定"
          @click="act(() => workstation.actions.execute('visualization.open-settings', 'hotkeys'))"
        />
      </div>
    </UiPopover>
  </div>
</template>

<style scoped>
.review {
  min-height: 64px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 8px 12px;
  border-top: 1px solid var(--line);
  background: var(--surface-1);
  color: #f4f4f5;
  overflow-x: auto;
}
.review > * {
  flex: none;
}
.review__what {
  display: grid;
  margin: 0;
}
.review__what b {
  font-size: 0.86rem;
}
.review small,
.review__group > span {
  color: #a3acb6;
  font-size: 0.75rem;
}
.review__group {
  display: flex;
  align-items: center;
  gap: 8px;
}
.choices {
  display: flex;
  overflow: hidden;
  border: 1px solid #3a424b;
  border-radius: 6px;
}
.choices button {
  min-width: 56px;
  min-height: 38px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  color: #d5dbe1;
  cursor: pointer;
  font-size: 0.82rem;
  font-weight: 650;
}
.choices button + button {
  border-left: 1px solid #3a424b;
}
.choices button:hover:not(:disabled, [aria-pressed='true']) {
  background: #ffffff14;
}
.choices button[aria-pressed='true'] {
  background: #e6eaee;
  color: #14181c;
}
.choices button:focus-visible {
  outline: 2px solid #8dd1ed;
  outline-offset: -2px;
}
.review__delete {
  color: #f0a0a0;
}
.review__space {
  flex: 1 1 0;
}
.review__count {
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #e0a13a;
  color: #1a1408;
  font-size: 0.75rem;
}
.review__menu {
  width: 260px;
}
.review__doubt {
  max-width: 330px;
  margin: 0;
  color: #f0b95a;
  font-size: 0.82rem;
  font-weight: 600;
  line-height: 1.35;
}
.choices button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.choices .yes {
  background: #f0b95a;
  color: #17130a;
  font-weight: 700;
}
</style>
