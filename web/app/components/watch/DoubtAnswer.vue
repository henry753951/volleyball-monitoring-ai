<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { createCoachDomainClient, type CoachRally, type RallyPoint } from '~/lib/coach/coachDomain'
import { createGraphQLTransport } from '~/lib/app/coreDomain'
import { doubtAnswers, type Doubt } from '~/utils/annotate/rallyReview'

/** A doubt about a point, answered on the spot, wherever the rally is listed. */
const props = defineProps<{
  rally: CoachRally
  doubt: Doubt
  nameOf: (teamId: string) => string
}>()
const emit = defineEmits<{ answered: [] }>()
const open = ref(false)
const pending = ref<RallyPoint | null>(null)
const failed = ref(false)
const answers = computed(() => doubtAnswers(props.rally, props.doubt, props.nameOf))
async function answer(point: RallyPoint) {
  if (pending.value) return
  pending.value = point
  failed.value = false
  try {
    await createCoachDomainClient(createGraphQLTransport('/graphql')).setRallyPoint(
      props.rally.id,
      point,
    )
    open.value = false
    emit('answered')
  } catch (cause) {
    console.warn('[doubt]', cause)
    failed.value = true
  } finally {
    pending.value = null
  }
}
</script>

<template>
  <UiPopover v-model:open="open" side="left" align="center" aria-label="這球誰得分">
    <template #trigger
      ><button type="button" class="ask" :title="doubt.text">確認</button></template
    >
    <div class="doubt">
      <p>{{ doubt.ask?.question ?? doubt.text }}</p>
      <button
        v-for="item in answers"
        :key="item.point"
        type="button"
        :class="[item.point, { yes: item.yes }]"
        :disabled="pending !== null"
        @click="answer(item.point)"
      >
        {{ item.label }}<Check v-if="item.yes" :size="17" aria-hidden="true" />
      </button>
      <p v-if="failed" role="alert">沒有存成，請再試一次</p>
    </div>
  </UiPopover>
</template>

<style scoped>
.ask {
  min-width: 52px;
  height: 100%;
  min-height: 44px;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: var(--warn);
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
}
.ask:hover {
  background: color-mix(in srgb, var(--warn) 16%, transparent);
}
.doubt {
  display: grid;
  gap: 4px;
  width: 272px;
  font-size: 14px;
}
.doubt p {
  margin: 0;
  padding: 6px 8px 8px;
  color: var(--text);
  line-height: 1.55;
}
.doubt button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.doubt button {
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}
.doubt button:hover:not(:disabled) {
  background: var(--surface-3);
}
.doubt .yes,
.doubt .yes:hover:not(:disabled) {
  background: var(--fill);
  color: var(--on-fill);
  font-weight: 650;
}
.doubt .yes:hover:not(:disabled) {
  background: color-mix(in srgb, var(--fill) 88%, var(--on-fill));
}
/* Rare answers stand back. */
.doubt :is(.none, .pause):not(.yes, :hover) {
  background: none;
  color: var(--text-2);
}
.doubt small {
  font-size: 12px;
  font-weight: 400;
}
</style>
