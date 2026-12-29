<script setup lang="ts">
import { barParent } from '~/utils/match/matchBar'
import { rallyName } from '~/utils/match/rallyName'
import { ChevronDown, ChevronLeft, ChevronRight, ListTree } from 'lucide-vue-next'

/** Under a replay: the rally before, which one this is, the rally after, and its hits. */
const props = defineProps<{ matchId: string }>()
const route = useRoute()
const status = useCoachRallyStatus()
const router = useRouter()
/** The way back keeps the filter and the place in the list. */
function leave() {
  const parent = barParent(route)
  const previous: unknown = window.history.state?.back
  if (typeof previous === 'string' && previous.split('?')[0] === parent.path) router.back()
  else void router.replace(parent)
}
const hitsOpen = useState('coach-replay-timeline-details-open', () => false)

/** Stays one step in the history, so one press on back leaves the replays. */
function open(rallyId: string | null | undefined) {
  if (!rallyId) return
  const { event_us: _moment, ...query } = route.query
  void navigateTo({ path: `/matches/${props.matchId}/replay/${rallyId}`, query }, { replace: true })
}
</script>

<template>
  <footer class="surface-dark rally-status" aria-label="切換回合">
    <UiIconButton class="rally-status__back" label="返回" @click="leave"
      ><ChevronDown :size="24"
    /></UiIconButton>
    <div class="rally-status__nav-group">
      <UiButton
        variant="ghost"
        class="rally-status__nav"
        :disabled="!status?.previousRallyId"
        aria-label="上一球"
        @click="open(status?.previousRallyId)"
        ><ChevronLeft :size="20" /><span>上一球</span></UiButton
      >
      <UiButton
        variant="ghost"
        class="rally-status__nav rally-status__nav--next"
        :disabled="!status?.nextRallyId"
        aria-label="下一球"
        @click="open(status?.nextRallyId)"
        ><span>下一球</span><ChevronRight :size="20"
      /></UiButton>
    </div>
    <p v-if="status">
      <strong>第 {{ status.setNumber }} 局 {{ rallyName(status.rallyOrdinal) }}</strong
      ><span>{{ status.filter ?? `${status.contactCount} 次觸球` }}</span>
    </p>
    <span v-else />
    <UiButton
      variant="ghost"
      class="rally-status__timeline"
      :aria-expanded="hitsOpen"
      aria-label="擊球明細"
      @click="hitsOpen = true"
      ><ListTree :size="20" /><span>擊球明細</span></UiButton
    >
  </footer>
</template>

<style scoped>
.rally-status {
  position: relative;
  z-index: var(--z-bar);
  min-height: calc(var(--bar) + env(safe-area-inset-bottom));
  box-sizing: border-box;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--s4);
  padding: 0 max(var(--s2), env(safe-area-inset-right)) env(safe-area-inset-bottom)
    max(var(--s2), env(safe-area-inset-left));
  border-top: 1px solid var(--line);
  background: var(--bg);
}
.rally-status__back {
  display: none;
}
.rally-status__nav-group {
  display: flex;
}
.rally-status :deep(.ui-button) {
  color: var(--text);
  font-size: var(--text-base);
}
.rally-status__timeline {
  justify-self: end;
}
.rally-status p {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  margin: 0;
  white-space: nowrap;
}
.rally-status p strong {
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.rally-status p span {
  color: var(--text-2);
  font-size: var(--text-md);
}
@media (max-width: 860px) {
  .rally-status__nav span,
  .rally-status__timeline span,
  .rally-status p span {
    display: none;
  }
}
/* On a phone this is the bar of the page, with the way back at its start. */
@media (max-width: 760px) {
  .rally-status {
    min-height: calc(54px + env(safe-area-inset-bottom));
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    gap: 0;
  }
  .rally-status__back {
    display: inline-flex;
  }
  .rally-status p {
    justify-content: center;
  }
}
</style>
