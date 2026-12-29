<script setup lang="ts">
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'

type Player = CoachMatchAnalytics['players'][number]
/** One team at a time, who touched the ball most on top. Upright it is a strip above the page. */
const props = defineProps<{
  teams: { id: string; name: string; side: 'home' | 'away' }[]
  teamId: string | null
  players: readonly Player[]
  /** How often each of them touched the ball. */
  touches: ReadonlyMap<string, number>
  /** A player, or null for the whole team. */
  selectedId: string | null
}>()
const emit = defineEmits<{ team: [id: string]; pick: [id: string | null] }>()
const side = computed(() => props.teams.find(team => team.id === props.teamId)?.side ?? 'home')
const tabs = computed(() =>
  props.teams.map(team => ({ value: team.id, label: team.name, dot: `var(--${team.side})` })),
)
const active = computed(() => props.players.filter(item => props.touches.get(item.roster_entry_id)))
const quiet = computed(() => props.players.filter(item => !props.touches.get(item.roster_entry_id)))
const all = ref(false)
const rows = computed(() => [
  ...active.value,
  ...quiet.value.filter(item => all.value || item.roster_entry_id === props.selectedId),
])
const total = computed(() =>
  active.value.reduce((sum, item) => sum + props.touches.get(item.roster_entry_id)!, 0),
)

const list = useTemplateRef<HTMLElement>('list')
/** A link may name somebody far down, or far to the right in the strip. */
function reveal() {
  const box = list.value
  const row = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
  if (!box || !row) return
  const [item, room] = [row.getBoundingClientRect(), box.getBoundingClientRect()]
  if (item.top < room.top) box.scrollTop -= room.top - item.top
  else if (item.bottom > room.bottom) box.scrollTop += item.bottom - room.bottom
  if (item.left < room.left) box.scrollLeft -= room.left - item.left + 24
  else if (item.right > room.right) box.scrollLeft += item.right - room.right + 24
}
watch([() => props.selectedId, () => props.teamId], () => void nextTick(reveal))
onMounted(() => requestAnimationFrame(reveal))
</script>

<template>
  <nav class="picker" :class="side" aria-label="選球員">
    <UiTabs
      class="picker__teams"
      :model-value="teamId ?? ''"
      as="filter"
      fill
      :options="tabs"
      aria-label="哪一隊"
      @update:model-value="emit('team', $event)"
    />
    <div ref="list" class="picker__list">
      <button type="button" :aria-pressed="selectedId === null" @click="emit('pick', null)">
        <b>全隊</b><span /><em>{{ total }}<small>球</small></em>
      </button>
      <button
        v-for="player in rows"
        :key="player.roster_entry_id"
        type="button"
        :aria-pressed="selectedId === player.roster_entry_id"
        @click="emit('pick', player.roster_entry_id)"
      >
        <b>{{ player.jersey_number }}</b
        ><span>{{ player.name }}</span
        ><em>{{ touches.get(player.roster_entry_id) ?? 0 }}<small>球</small></em>
      </button>
      <button v-if="quiet.length && !all" type="button" class="picker__quiet" @click="all = true">
        另外 {{ quiet.length }} 人沒有球
      </button>
      <slot />
    </div>
  </nav>
</template>

<style scoped>
.picker {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--line);
}
.picker.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.picker__teams {
  flex: none;
  padding: var(--s3) var(--s3) var(--s2);
}
.picker__list {
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.picker button:not(.ui-tab) {
  width: 100%;
  min-height: 52px;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4) 0 var(--s3);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--t-base) var(--ease-out);
}
.picker__list b {
  border-radius: var(--r2);
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 38px;
  text-align: center;
  transition:
    background-color var(--t-base) var(--ease-out),
    color var(--t-base) var(--ease-out);
}
.picker__list button:first-child b {
  font-family: inherit;
  font-size: var(--text-md);
}
.picker__list span {
  overflow: hidden;
  font-size: var(--text-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.picker__list em {
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-md);
  font-style: normal;
  font-variant-numeric: tabular-nums;
}
.picker__list small {
  margin-left: 2px;
  font-size: var(--text-xs);
}
.picker__list button[aria-pressed='true'] {
  background: var(--surface-2);
}
.picker__list button[aria-pressed='true'] b {
  background: var(--kit);
  color: var(--kit-ink);
}
.picker__list button[aria-pressed='true'] span {
  font-weight: var(--weight-strong);
}
.picker__list button:not([aria-pressed='true']):active {
  background: var(--surface);
}
.picker button.picker__quiet {
  display: block;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.picker button:focus-visible {
  outline-offset: -2px;
}
@media (max-width: 960px) {
  .picker {
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
  .picker__teams {
    width: 260px;
    box-sizing: border-box;
    padding: var(--s2) var(--s3);
  }
  .picker__list {
    display: flex;
    gap: 2px;
    padding: 0 var(--s3) var(--s2);
    overflow: auto hidden;
    scrollbar-width: none;
  }
  .picker__list::-webkit-scrollbar {
    display: none;
  }
  .picker button:not(.ui-tab) {
    width: 84px;
    min-height: 68px;
    flex: none;
    grid-template-columns: minmax(0, 1fr);
    align-content: center;
    gap: 2px;
    padding: 0 6px;
    border-radius: var(--r2);
    text-align: center;
  }
  .picker__list b {
    justify-self: center;
    min-width: 44px;
    line-height: 34px;
  }
  .picker__list span {
    font-size: var(--text-xs);
  }
  .picker__list span:empty::before {
    content: '\00a0';
  }
  .picker__list em {
    display: none;
  }
}
@media (max-width: 760px) {
  .picker button:not(.ui-tab) {
    width: 72px;
    min-height: 60px;
  }
  .picker__list b {
    font-size: var(--text-lg);
    line-height: 30px;
  }
}
</style>
