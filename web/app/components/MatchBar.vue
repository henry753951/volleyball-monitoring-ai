<script setup lang="ts">
import {
  ChevronLeft,
  Ellipsis,
  MonitorPlay,
  MonitorUp,
  Settings2,
  SlidersHorizontal,
} from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { openStageWindow } from '~/lib/stageWindow'
import { barParent } from '~/utils/matchBar'

/** The one bar of every page of a match: back, who plays, the four pages, the line, the desk. */
const props = defineProps<{ matchId: string }>()
const route = useRoute()
const router = useRouter()
const sections = [
  { id: 'live', label: '比賽' },
  { id: 'players', label: '球員' },
  { id: 'stats', label: '統計' },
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
      <NuxtLink
        v-for="(item, index) in sections"
        :key="item.id"
        :to="`/matches/${matchId}/${item.id}`"
        :replace="!isReplay"
        :aria-current="active === index ? 'page' : undefined"
        >{{ item.label }}</NuxtLink
      >
      <i
        class="coach-tabs__line"
        :style="active < 0 ? { opacity: 0 } : { transform: `translateX(${active * 100}%)` }"
      />
    </nav>
    <div class="coach-toolbar__actions">
      <ConnectionStatus />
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
          <UiButton
            variant="ghost"
            block
            class="more__item"
            href="/control"
            target="_blank"
            rel="noopener"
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
  --tab: 76px;
  position: relative;
  align-self: stretch;
  display: grid;
  grid-template-columns: repeat(4, var(--tab));
  margin-right: var(--s3);
}
.coach-tabs a {
  display: grid;
  place-items: center;
  color: var(--text-2);
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
  text-decoration: none;
  transition: color var(--t-fast) ease-out;
}
.coach-tabs a[aria-current] {
  color: var(--text);
}
@media (hover: hover) {
  .coach-tabs a:hover {
    color: var(--text);
  }
}
.coach-tabs a:focus-visible {
  outline-offset: -3px;
}
/* One line that travels to the page you chose. */
.coach-tabs__line {
  position: absolute;
  bottom: 0;
  left: 0;
  width: var(--tab);
  height: 3px;
  pointer-events: none;
  transition: transform var(--t-base) var(--ease-move);
}
.coach-tabs__line::after {
  position: absolute;
  inset: 0 14px;
  background: var(--fill);
  content: '';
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
    --tab: 66px;
    margin-right: 0;
  }
  .coach-toolbar__director {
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
  .coach-toolbar__director {
    display: none;
  }
  .coach-tabs {
    --tab: 25%;
  }
  .more__desk {
    display: inline-flex;
  }
}
</style>
