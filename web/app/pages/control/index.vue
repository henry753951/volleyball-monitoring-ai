<script setup lang="ts">
import { Plus, Search } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import type { DeepReadonly } from 'vue'
import type { Match } from '~/lib/app/coreDomain'
import type { OperationsDashboardSnapshot } from '~/lib/match/operationsMonitor'
import { matchDisplay } from '~/composables/match/useMatchTitle'
import { faultsOf, machinesOf } from '~/utils/match/machines'
import { runRows } from '~/utils/match/runList'

/** Every match and what happens with it now; behind the second tab, the computers that do it. */
definePageMeta({ layout: 'coach' })
useHead({ title: '控制台 · VollyAI' })

const list = useMatches()
list.keepFresh()
const viewer = useViewerState().viewer
const mayRun = computed(() =>
  ['ADMIN', 'OPERATOR'].includes(viewer.value?.role.toUpperCase() ?? ''),
)
const monitor = useOperationsMonitor()
const snapshot = computed(() => monitor.snapshot.value as OperationsDashboardSnapshot | null)
const facts = computed(() => snapshot.value?.operations ?? null)

const rows = computed(() =>
  runRows(list.matches.value as Match[], facts.value?.streams ?? [], [
    ...(facts.value?.aiWork ?? []),
    ...(facts.value?.providerWork ?? []),
  ]),
)
const search = ref('')
const shown = computed(() => {
  const words = search.value.trim().toLocaleLowerCase()
  return words
    ? rows.value.filter(row => `${row.label} ${row.note ?? ''}`.toLocaleLowerCase().includes(words))
    : rows.value
})
/** A field to search in is only in the way while everything fits on the screen. */
const SEARCH_FROM = 9

const part = useMatchChoice('show', value => value === 'machines')
const view = computed({
  get: () => (part.value === 'machines' ? 'machines' : 'matches'),
  set: value => (part.value = value === 'machines' ? 'machines' : null),
})
/** Something about the computers needs a person. */
const trouble = computed(() => {
  if (!snapshot.value || !facts.value) return false
  return (
    snapshot.value.readiness.status !== 'ready' ||
    !machinesOf(facts.value.aiWorkers, []).some(machine => machine.online) ||
    faultsOf(facts.value.providerWork).some(fault => fault.rallyIds.length)
  )
})
const tabs = computed(() => [
  { value: 'matches', label: '比賽' },
  { value: 'machines', label: '電腦', ...(trouble.value ? { dot: 'var(--bad)' } : {}) },
])
function nameOf(matchId: string | null, otherwise: string) {
  const match = list.matches.value.find(item => item.id === matchId)
  return match ? matchDisplay(match).label : otherwise
}

const deleting = shallowRef<DeepReadonly<Match> | null>(null)
const deletePending = ref(false)
const deleteError = shallowRef<Error | null>(null)
function ask(matchId: string) {
  deleteError.value = null
  deleting.value = list.matches.value.find(match => match.id === matchId) ?? null
}
const bytes = computed(
  () => facts.value?.matchMedia.find(item => item.matchId === deleting.value?.id)?.storedBytes,
)
async function remove() {
  if (!deleting.value) return
  deletePending.value = true
  deleteError.value = null
  try {
    await useCoreDomain().deleteMatch(deleting.value.id)
    deleting.value = null
    toast.success('場次已刪除')
    void list.refresh()
  } catch (cause) {
    console.warn('[control]', cause)
    deleteError.value = new Error(
      cause instanceof Error && /\p{Script=Han}/u.test(cause.message)
        ? cause.message
        : '沒有刪除成功，請再試一次。',
    )
  } finally {
    deletePending.value = false
  }
}
</script>

<template>
  <section class="control">
    <h1 class="page-heading" tabindex="-1">控制台</h1>
    <div class="control__page">
      <div class="control__top">
        <UiTabs v-model="view" :options="tabs" variant="line" aria-label="控制台" />
        <label v-if="view === 'matches' && rows.length >= SEARCH_FROM" class="control__search"
          ><Search :size="18" aria-hidden="true" /><input
            v-model="search"
            type="search"
            placeholder="找比賽"
            aria-label="找比賽"
        /></label>
        <UiAiExplain />
        <UiButton v-if="mayRun" class="control__new" to="/matches/new"
          ><Plus :size="18" />新增場次</UiButton
        >
      </div>

      <template v-if="view === 'matches'">
        <UiSkeleton v-if="!list.loaded.value && !list.error.value" :count="8" row="61px" />
        <UiState
          v-else-if="!list.loaded.value"
          kind="error"
          title="場次讀不到"
          :line="list.error.value?.message"
          :error="list.error.value"
          :retrying="list.pending.value"
          @retry="list.refresh"
        />
        <UiState
          v-else-if="!rows.length"
          title="還沒有場次"
          line="上傳一場影片，或開始直播，其他的會自己完成。"
        />
        <UiState v-else-if="!shown.length" title="找不到這場比賽" />
        <ol v-else>
          <li v-for="row in shown" :key="row.id"><RunRow :row="row" @delete="ask(row.id)" /></li>
        </ol>
      </template>
      <template v-else>
        <RunMachines
          v-if="snapshot"
          :snapshot="snapshot"
          :name-of="nameOf"
          @changed="monitor.refresh"
        />
        <UiState
          v-else-if="monitor.error.value"
          kind="error"
          title="電腦的狀態讀不到"
          :line="monitor.error.value.message"
          :error="monitor.error.value"
          :retrying="monitor.pending.value"
          @retry="monitor.refresh"
        />
        <UiSkeleton v-else :count="6" row="53px" />
      </template>
    </div>
    <MatchDeleteDialog
      :open="Boolean(deleting)"
      :match="deleting"
      :bytes="bytes"
      :pending="deletePending"
      :error="deleteError"
      @close="deleting = null"
      @confirm="remove"
    />
  </section>
</template>

<style scoped>
.control {
  --run-columns: 132px minmax(0, 1fr) 64px 92px 84px auto var(--tap);
  height: 100%;
  overflow: hidden auto;
  scrollbar-gutter: stable;
}
.control__page {
  width: min(100%, 1320px);
  box-sizing: border-box;
  margin: 0 auto;
  padding: 0 max(var(--gutter), env(safe-area-inset-right)) var(--s7)
    max(var(--gutter), env(safe-area-inset-left));
}
.control__top {
  position: sticky;
  z-index: var(--z-sticky);
  top: 0;
  min-height: 64px;
  display: flex;
  align-items: center;
  gap: var(--s4);
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}
.control__new {
  margin-left: auto;
}
.control__search {
  min-width: 0;
  width: 260px;
  height: var(--tap);
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin-left: var(--s4);
  color: var(--text-2);
}
.control__search input {
  min-width: 0;
  width: 100%;
  height: 100%;
  padding: 0 var(--s2);
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: var(--text-md);
}
.control__search input::placeholder {
  color: var(--text-2);
}
.control__search input:focus-visible {
  outline-offset: -2px;
}
.control ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
@media (max-width: 1100px) {
  .control {
    --run-columns: 120px minmax(0, 1fr) 52px 84px 76px auto var(--tap);
  }
}
@media (max-width: 900px) {
  .control {
    --run-columns: 112px minmax(0, 1fr) 44px 74px 72px auto var(--tap);
  }
}
</style>
