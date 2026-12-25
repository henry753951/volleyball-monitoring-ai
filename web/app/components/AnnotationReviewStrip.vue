<script setup lang="ts">
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Download,
  Ellipsis,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import type { CoachRally, CoachTeam } from '~/lib/coachDomain'
import { useAnnotationWorkstationService } from '~/services/annotation-workstation/annotation-workstation.service'
import { nextToReview, pointSource, rallyName, reviewReasons } from '~/utils/rallyReview'

/**
 * What a person can do with a rally the AI made. The AI cuts, judges and names by itself; marking by
 * hand is only for a rally that it missed.
 */
const props = defineProps<{
  rally: CoachRally | null
  rallies: readonly CoachRally[]
  teams: readonly CoachTeam[]
  duration: string
  /** The picture stands at a known time, so a cut can be moved there. */
  cursorAvailable: boolean
  /** The hits can be corrected. */
  hitsAvailable: boolean
}>()
const emit = defineEmits<{ 'set-cut': [edge: 'start' | 'end']; manual: []; hits: [] }>()
const workstation = useAnnotationWorkstationService()
if (!workstation.segments || !workstation.timeline)
  throw new Error('Review strip requires segment and timeline workstation services')
const { segments, timeline } = workstation
const reasons = computed(() => reviewReasons(props.rallies))
const next = computed(() => nextToReview(props.rallies, props.rally?.id ?? null))
const teamName = (id: string) => {
  const team = props.teams.find(item => item.id === id)
  return team?.shortName || team?.name || '—'
}
const points = computed(() => {
  const submission = props.rally?.submission
  if (!submission) return []
  const side = submission.scoring_court_side
  return [
    { point: 'left' as const, label: teamName(submission.left_team_id), chosen: side === 'left' },
    {
      point: 'right' as const,
      label: teamName(submission.right_team_id),
      chosen: side === 'right',
    },
    { point: 'none' as const, label: '沒人', chosen: !side && !props.rally?.not_played },
  ]
})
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
      <p class="review__what">
        <b>第 {{ rally.display_set_number }} 局 {{ rallyName(rally) }}</b>
        <small
          >{{ rally.submission.analysis?.contact_count ?? rally.submission.contact_count }} 次擊球 ·
          {{ duration }}</small
        >
      </p>
      <div class="review__group" role="group" aria-label="誰得分">
        <span>{{ rally.not_played ? '其實是比賽？' : '誰得分' }}</span>
        <div class="choices">
          <button
            v-for="choice in points"
            :key="choice.point"
            type="button"
            :aria-pressed="choice.chosen"
            :disabled="segments.pointPending.value !== null"
            @click="segments.setPoint(rally.id, choice.point)"
          >
            {{ choice.label }}
          </button>
        </div>
        <small>{{ reasons.get(rally.id) ?? pointSource(rally) }}</small>
      </div>
      <div class="review__group" role="group" aria-label="切點">
        <UiButton
          variant="secondary"
          :disabled="!cursorAvailable || segments.cutPending.value"
          title="把這球的開頭改到播放位置，會重新分析"
          @click="emit('set-cut', 'start')"
          ><ArrowRightToLine :size="16" />開頭改到這裡</UiButton
        >
        <UiButton
          variant="secondary"
          :disabled="!cursorAvailable || segments.cutPending.value"
          title="把這球的結尾改到播放位置，會重新分析"
          @click="emit('set-cut', 'end')"
          ><ArrowLeftToLine :size="16" />結尾改到這裡</UiButton
        >
      </div>
      <UiButton variant="secondary" :disabled="!hitsAvailable" @click="emit('hits')"
        ><Pencil :size="16" />改擊球</UiButton
      >
      <UiButton
        variant="ghost"
        class="review__delete"
        :disabled="segments.deletePending.value"
        @click="segments.requestDelete(rally.id, rally.submission.id)"
        ><Trash2 :size="16" />刪除這球</UiButton
      >
    </template>
    <p v-else class="review__what">
      <b>AI 會自己切球、判斷得分和認球員</b>
      <small>點一球就能檢查和修改</small>
    </p>
    <span class="review__space" />
    <UiButton v-if="next" @click="timeline.selectRally(next)"
      >下一個要檢查<b class="review__count">{{ reasons.size }}</b></UiButton
    >
    <small v-else class="review__done">沒有要檢查的球</small>
    <UiPopover v-model:open="more" side="top" align="end" aria-label="更多">
      <template #trigger
        ><UiIconButton label="更多"><Ellipsis :size="20" /></UiIconButton
      ></template>
      <div class="review__menu">
        <UiRow
          button
          title="手動補一球"
          sub="AI 漏掉的球，從頭自己標"
          @click="act(() => emit('manual'))"
          ><template #trail><Plus :size="16" aria-hidden="true" /></template
        ></UiRow>
        <UiRow
          v-if="rally && correction.enabled"
          button
          title="整球重新標記"
          sub="保留原本的，另外開一份來改"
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
</style>
