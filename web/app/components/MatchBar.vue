<script setup lang="ts">
import {
  ChartNoAxesColumn,
  ChevronLeft,
  Ellipsis,
  MonitorPlay,
  MonitorUp,
  Play,
  Settings2,
  SlidersHorizontal,
  UsersRound,
} from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { openStageWindow } from '~/lib/stageWindow'
import { liveCaptureId } from '~/utils/stagePresentation'
import { barParent } from '~/utils/matchBar'

/** The one bar of every page of a match: back, who plays, the three match pages and the desk. */
const props = defineProps<{ matchId: string }>()
const route = useRoute()
const router = useRouter()
const sections = [
  { id: 'live', label: '比賽', icon: Play },
  { id: 'players', label: '球員', icon: UsersRound },
  { id: 'stats', label: '統計', icon: ChartNoAxesColumn },
]
const isReplay = computed(() => route.path.startsWith(`/matches/${props.matchId}/replay/`))
const active = computed(() =>
  isReplay.value ? 0 : sections.findIndex(item => route.path.split('/')[3] === item.id),
)

// Shares the data of the page below; 0 means it asks for nothing on its own later.
const state = useCoachMatchState(() => props.matchId, { refreshIntervalMs: 0 })
watch(() => state.data.value?.match, noteMatchKits, { immediate: true })
const listed = useMatches().matches
const match = computed(
  () => state.data.value?.match ?? listed.value.find(item => item.id === props.matchId) ?? null,
)
const live = computed(() => !!state.data.value && !!liveCaptureId(state.data.value.match))
const title = useMatchTitle(match)
const label = computed(() => (match.value ? title.value.label : ''))
const note = computed(() => title.value.note)
useHead({
  title: () =>
    [sections[active.value]?.label, label.value || 'VollyAI'].filter(Boolean).join(' · '),
})

const parent = computed(() => barParent(route))
const parentHref = computed(() => router.resolve(parent.value).href)
function goBack(event: MouseEvent) {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  // The way back keeps the filter and the place in the list; a new entry would not.
  const previous: unknown = window.history.state?.back
  if (typeof previous === 'string' && previous.split('?')[0] === parent.value.path) router.back()
  else void router.replace(parent.value)
}

const desk = computed(() => ({
  path: `/director/${props.matchId}`,
  query: { from: route.fullPath },
}))
const running = useStageRunning(() => props.matchId)
const menu = ref(false)
/** The big screen is a second window, which only a computer has. */
const desktop = ref(false)
onMounted(() => (desktop.value = window.matchMedia('(hover: hover) and (pointer: fine)').matches))
watch(
  () => route.path,
  () => (menu.value = false),
)
async function openStage() {
  menu.value = false
  if (!(await openStageWindow(`/stage/${props.matchId}`)))
    toast.error('瀏覽器擋住了新視窗，請允許後再試一次。')
}
</script>

<template>
  <header class="surface-dark coach-toolbar">
    <a
      :href="parentHref"
      class="coach-toolbar__back"
      :aria-label="isReplay ? '返回' : '返回場次列表'"
      @click="goBack"
      ><ChevronLeft :size="22"
    /></a>
    <strong class="coach-toolbar__title">{{ label }}</strong>
    <nav class="coach-tabs" aria-label="場次導覽">
      <template v-for="(item, index) in sections" :key="item.id">
        <span v-if="active === index && !isReplay" class="ui-tab" aria-current="page">
          <component :is="item.icon" :size="15" aria-hidden="true" />{{ item.label }}
        </span>
        <NuxtLink v-else class="ui-tab" :to="`/matches/${matchId}/${item.id}`" :replace="!isReplay">
          <component :is="item.icon" :size="15" aria-hidden="true" />{{ item.label }}
        </NuxtLink>
      </template>
    </nav>
    <div class="coach-toolbar__actions">
      <ConnectionStatus :live="live" />
      <UiButton
        variant="secondary"
        class="coach-toolbar__director"
        :to="desk"
        :aria-label="running ? '導播台，大螢幕播出中' : '導播台'"
        ><MonitorPlay :size="18" /><span>導播台</span><i v-if="running" class="coach-toolbar__air"
      /></UiButton>
      <UiPopover
        :open="menu"
        side="bottom"
        align="end"
        aria-label="更多"
        @update:open="menu = $event"
      >
        <template #trigger>
          <button type="button" class="coach-toolbar__more" aria-label="更多">
            <Ellipsis :size="22" />
          </button>
        </template>
        <div class="more">
          <p v-if="label">
            <strong>{{ label }}</strong>
            <small v-if="note">{{ note }}</small>
          </p>
          <UiButton variant="ghost" block class="more__item more__desk" :to="desk"
            ><MonitorPlay :size="18" />導播台</UiButton
          >
          <UiButton variant="ghost" block class="more__item" :to="`/matches/${matchId}/setup`"
            ><Settings2 :size="18" />場次設定</UiButton
          >
          <UiButton
            v-if="desktop"
            variant="ghost"
            block
            class="more__item"
            :disabled="running"
            @click="openStage"
            ><MonitorUp :size="18" />{{ running ? '大螢幕播出中' : '開啟大螢幕' }}</UiButton
          >
          <UiButton variant="ghost" block class="more__item" to="/control"
            ><SlidersHorizontal :size="18" />控制台</UiButton
          >
          <AuthSessionButton class="more__leave" />
        </div>
      </UiPopover>
    </div>
  </header>
</template>

<style scoped>
.coach-toolbar {
  position: relative;
  z-index: var(--z-bar);
  height: calc(var(--bar) + env(safe-area-inset-top));
  box-sizing: border-box;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--s2);
  padding: env(safe-area-inset-top) max(var(--s2), env(safe-area-inset-right)) 0
    max(var(--s2), env(safe-area-inset-left));
  background: var(--bg);
}
.coach-toolbar__back,
.coach-toolbar__more {
  width: var(--tap);
  height: var(--tap);
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: inherit;
  cursor: pointer;
}
@media (hover: hover) {
  .coach-toolbar__back:hover,
  .coach-toolbar__more:hover {
    background: var(--hover);
  }
}
.coach-toolbar__title {
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.coach-tabs {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 76px;
  gap: var(--s1);
  margin-right: var(--s3);
}
.coach-tabs .ui-tab {
  min-width: 0;
  font-size: var(--text-md);
  background: transparent;
}
.coach-tabs span {
  cursor: default;
}
.coach-toolbar__actions {
  display: flex;
  align-items: center;
  gap: var(--s1);
}
.coach-toolbar__air {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--onair);
}
.more {
  width: 248px;
}
.more p {
  display: grid;
  gap: 2px;
  margin: 0 0 6px;
  padding: 6px var(--s3) 10px;
  border-bottom: 1px solid var(--line);
}
.more p strong {
  font-size: var(--text-md);
}
.more p small {
  color: var(--text-2);
  font-size: var(--text-sm);
  line-height: 1.4;
}
.more__item {
  justify-content: flex-start;
  padding-inline: var(--s3);
  color: var(--text);
}
.more__leave {
  width: 100%;
  margin-top: 6px;
  border-top: 1px solid var(--line);
  border-radius: 0;
  color: var(--text-2);
  text-align: left;
}
.more__desk {
  display: none;
}
@media (max-width: 1100px) {
  .coach-tabs {
    grid-auto-columns: 76px;
    margin-right: 0;
  }
  .coach-tabs .ui-tab {
    padding-inline: 6px;
  }
  .coach-toolbar__actions .coach-toolbar__director {
    width: var(--tap);
    padding: 0;
  }
  .coach-toolbar__director span {
    display: none;
  }
  .coach-toolbar__air {
    position: absolute;
    top: 7px;
    right: 7px;
  }
}
@media (max-width: 620px) {
  .coach-toolbar {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }
  .coach-toolbar__title,
  .coach-toolbar__actions .coach-toolbar__director {
    display: none;
  }
  .coach-tabs {
    grid-auto-columns: minmax(0, 1fr);
  }
  .coach-tabs .ui-tab {
    padding-inline: 0;
    font-size: var(--text-md);
  }
  .more__desk {
    display: inline-flex;
  }
}
@media (max-width: 420px) {
  .coach-tabs svg {
    display: none;
  }
}
</style>
