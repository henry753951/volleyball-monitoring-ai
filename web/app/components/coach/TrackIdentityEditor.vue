<script setup lang="ts">
import { createCoachDomainClient, type CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { createGraphQLTransport } from '~/lib/app/coreDomain'

/** Says who somebody in a rally is. The same player in the other rallies gets the name by itself. */
const props = defineProps<{
  track: CoachMatchAnalytics['tracks'][number]
  players: ReadonlyArray<{
    roster_entry_id: string
    team_id: string
    jersey_number: string
    name: string
  }>
  teamId: string | null
  /** Named at one of the hits, but not as the person in the picture. */
  suggestion?: { id: string; label: string } | null
}>()
const emit = defineEmits<{ changed: [] }>()
const pictureMissing = ref(false)
const saving = ref(false)
const failed = ref(false)
const chosen = ref(props.track.roster_entry_id ?? '')
const options = computed(() => [
  ...(chosen.value ? [] : [{ value: '', label: '選背號' }]),
  ...props.players
    .filter(player => !props.teamId || player.team_id === props.teamId)
    .toSorted((left, right) => Number(left.jersey_number) - Number(right.jersey_number))
    .map(player => ({
      value: player.roster_entry_id,
      label: `${player.jersey_number} ${player.name}`,
    })),
])
async function assign(id: string) {
  if (!id || saving.value) return
  const before = chosen.value
  chosen.value = id
  saving.value = true
  failed.value = false
  try {
    await createCoachDomainClient(createGraphQLTransport('/graphql')).assignTrackIdentity({
      analysisRunId: props.track.analysis_run_id,
      trackId: props.track.track_id,
      rosterEntryId: id,
    })
    emit('changed')
  } catch (cause) {
    console.warn('[player assignment]', cause)
    chosen.value = before
    failed.value = true
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="who" aria-label="指定球員">
    <img
      v-if="track.identity_preview_url && !pictureMissing"
      :src="track.identity_preview_url"
      alt="這位球員在影片中的樣子"
      @error="pictureMissing = true"
    />
    <div class="who__choice">
      <strong>這是哪一位球員？</strong>
      <UiSelect
        :model-value="chosen"
        :options="options"
        :disabled="saving"
        aria-label="選擇球員"
        @update:model-value="assign(String($event))"
      />
      <p v-if="failed" class="who__error" role="alert">沒有存成，請再試一次。</p>
      <p v-else aria-live="polite">
        {{ saving ? '儲存中' : chosen ? '已存好，選錯了直接改。' : '其他球裡同一位也會自動標上。' }}
      </p>
    </div>
    <UiButton
      v-if="!chosen && suggestion"
      variant="secondary"
      :disabled="saving"
      @click="assign(suggestion.id)"
      >可能是 {{ suggestion.label }}，就是這位</UiButton
    >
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
</style>
