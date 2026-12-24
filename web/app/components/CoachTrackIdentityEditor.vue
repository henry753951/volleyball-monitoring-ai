<script setup lang="ts">
import { useIdentityAssignmentController } from '~/composables/useIdentityAssignmentController'
import UiButton from './ui/Button.vue'
import UiSelect from './ui/Select.vue'

const NONE = '__unassigned__'
const props = defineProps<{
  matchId: string
  analysisRunId: string
  trackId: number
  teamId: string | null
  /** Named at one of the hits, but not as the person in the picture. */
  suggestion?: { id: string; label: string } | null
}>()
const emit = defineEmits<{ changed: [] }>()
const pictureMissing = ref(false)
const assignment = useIdentityAssignmentController({
  matchId: () => props.matchId,
  analysisRunId: () => props.analysisRunId,
  refreshKey: () => props.trackId,
  refreshAfterCommit: true,
  onChanged: () => emit('changed'),
})
const track = computed(() => assignment.view.model.track.byId(props.trackId))
const options = computed(() =>
  assignment.view.model.options
    .forTrack({ teamId: props.teamId, trackId: props.trackId })
    .map(option => ({
      value: option.value || NONE,
      label: option.value ? option.label : '還沒有指定',
    })),
)
const correction = computed(() => assignment.state.dialogs.correction)
/** The messages behind this are written for the annotation desk. */
const failed = computed(() => Boolean(assignment.state.error))
watch(
  () => assignment.state.error,
  message => message && console.warn('[player assignment]', message),
)
const selected = computed({
  get: () => track.value?.roster_entry_id ?? NONE,
  set: value => assign(value === NONE ? '' : value),
})
function assign(rosterEntryId: string) {
  assignment.actions.requestAssignment({ trackId: props.trackId, rosterEntryId })
}
</script>

<template>
  <section class="who" aria-label="指定球員">
    <img
      v-if="track?.identity_preview_url && !pictureMissing"
      :src="track.identity_preview_url"
      alt="這位球員在影片中的樣子"
      @error="pictureMissing = true"
    />
    <div class="who__choice">
      <strong>這是哪一位球員？</strong>
      <UiSelect
        v-model="selected"
        :options="options"
        :disabled="assignment.view.busy"
        aria-label="選擇球員"
      />
      <p v-if="failed" class="who__error" role="alert">沒有存成，請再試一次。</p>
      <p v-else aria-live="polite">
        {{
          assignment.state.savingTrackId === trackId
            ? '儲存中'
            : track?.roster_entry_id
              ? '已存好。選錯了可以直接改，之後在「已指定」也找得到。'
              : '選好後，數字會一起更新。'
        }}
      </p>
    </div>
    <UiButton
      v-if="track?.roster_entry_id"
      variant="secondary"
      :disabled="assignment.view.busy"
      @click="assign('')"
      >取消這個回合的指定</UiButton
    >
    <UiButton
      v-else-if="track && suggestion"
      variant="secondary"
      :disabled="assignment.view.busy"
      @click="assign(suggestion.id)"
      >可能是 {{ suggestion.label }}，就是這位</UiButton
    >
    <div v-if="correction" class="who__fix" role="group" aria-label="要改哪些球">
      <strong>改成「{{ correction.playerName }}」，要改哪些球？</strong>
      <p v-if="correction.previousPlayerName">現在是「{{ correction.previousPlayerName }}」。</p>
      <div>
        <UiButton variant="secondary" @click="assignment.actions.applyCorrection('clip_only')"
          >只改這個回合</UiButton
        >
        <UiButton variant="secondary" @click="assignment.actions.applyCorrection('from_here')">{{
          correction.occupiedGidLabel ? '兩位球員認反了，對調' : '這個回合和之後都改'
        }}</UiButton>
        <template v-if="!correction.occupiedGidLabel">
          <UiButton
            variant="secondary"
            @click="assignment.actions.applyCorrection('split_identity')"
            >這裡認錯人了，讓系統記住</UiButton
          >
          <UiButton
            v-for="candidate in correction.swapCandidates"
            :key="candidate.gidId"
            variant="secondary"
            @click="assignment.actions.swapGidBinding(candidate.gidId)"
            >和第 {{ candidate.setNumber }} 局第
            {{ candidate.rallyOrdinal }} 回合的那位對調</UiButton
          >
        </template>
        <UiButton variant="ghost" @click="assignment.actions.closeCorrection">取消</UiButton>
      </div>
    </div>
  </section>
</template>

<style scoped>
.who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
  padding: var(--s4);
  border-radius: var(--r2);
  background: var(--surface);
}
.who img {
  width: 72px;
  height: 96px;
  border-radius: var(--r1);
  background: var(--surface-2);
  object-fit: contain;
}
.who__choice {
  width: min(360px, 100%);
  display: grid;
  gap: var(--s2);
}
.who strong {
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.who p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
  line-height: 1.4;
}
.who p.who__error {
  color: var(--bad);
}
.who__fix {
  flex-basis: 100%;
  display: grid;
  gap: var(--s2);
}
.who__fix > div {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
</style>
