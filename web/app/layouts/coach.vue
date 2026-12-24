<script setup lang="ts">
import { ChevronLeft, ChevronRight, ListTree, MonitorPlay } from 'lucide-vue-next'

const route = useRoute()
const matchId = computed(() =>
  typeof route.params.matchId === 'string' ? route.params.matchId : '',
)
const hasMatchContext = computed(() => Boolean(matchId.value) && matchId.value !== 'new')
const isReplay = computed(() => /^\/matches\/[^/]+\/replay\/[^/]+\/?$/.test(route.path))
const matchTitle = useState('coach-shell-match-title', () => '')
const rallyStatus = useCoachRallyStatus()
const timelineDetailsOpen = useState('coach-replay-timeline-details-open', () => false)
const router = useRouter()
const usesFixedViewport = computed(() =>
  /^\/matches\/[^/]+\/(?:live|rallies|players|stats|replay\/[^/]+)\/?$/.test(route.path),
)
const nav = computed(() =>
  hasMatchContext.value
    ? [
        { to: `/matches/${matchId.value}/live`, label: '現場' },
        { to: `/matches/${matchId.value}/rallies`, label: '回合' },
        { to: `/matches/${matchId.value}/players`, label: '球員' },
        { to: `/matches/${matchId.value}/stats`, label: '統計' },
      ]
    : [],
)
const backNavigation = computed(() => {
  if (isReplay.value) return { to: `/matches/${matchId.value}/rallies`, label: '回合' }
  return { to: '/', label: '場次列表' }
})

function isNavActive(target: string) {
  if (target.endsWith('/rallies') && isReplay.value) return true
  return route.path === target || route.path === `${target}/`
}

function navigateRally(rallyId: string | null) {
  if (!rallyId) return
  void router.push(`/matches/${matchId.value}/replay/${rallyId}`)
}

useHead({ bodyAttrs: { class: 'coach-viewport-body' } })

watch(
  matchId,
  async id => {
    if (!id || id === 'new') {
      matchTitle.value = ''
      return
    }
    try {
      matchTitle.value = (await useCoreDomain().match(id))?.title ?? ''
    } catch {
      matchTitle.value = ''
    }
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="coach-shell"
    :class="{ 'coach-shell--match': hasMatchContext, 'coach-shell--replay': isReplay }"
  >
    <PwaInstallBanner />
    <LandscapeGuard />
    <header class="coach-toolbar">
      <NuxtLink
        v-if="hasMatchContext"
        :to="backNavigation.to"
        class="coach-toolbar__back"
        :aria-label="`返回${backNavigation.label}`"
        ><ChevronLeft :size="22"
      /></NuxtLink>
      <NuxtLink v-else to="/" class="coach-toolbar__brand" aria-label="VollyAI 場次列表"
        >VollyAI</NuxtLink
      >
      <strong class="coach-toolbar__title">{{ hasMatchContext ? matchTitle : '' }}</strong>
      <nav v-if="hasMatchContext" class="coach-tabs" aria-label="場次導覽">
        <NuxtLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          :aria-current="isNavActive(item.to) ? 'page' : undefined"
          >{{ item.label }}</NuxtLink
        >
      </nav>
      <div class="coach-toolbar__actions">
        <NuxtLink
          v-if="hasMatchContext"
          :to="`/director/${matchId}`"
          class="coach-toolbar__director"
          ><MonitorPlay :size="18" />導播台</NuxtLink
        ><WsPingBadge /><a v-if="!hasMatchContext" href="/control" target="_blank" rel="noopener"
          >控制台</a
        ><AuthSessionButton />
      </div>
    </header>
    <main
      class="coach-content"
      :class="{ 'coach-content--fixed': usesFixedViewport, 'coach-content--replay': isReplay }"
    >
      <div v-if="usesFixedViewport" class="coach-content__inner coach-content__inner--fixed">
        <slot />
      </div>
      <UiScrollArea v-else class="coach-content__scroll"
        ><div class="coach-content__inner"><slot /></div
      ></UiScrollArea>
    </main>

    <footer v-if="isReplay" class="rally-status" aria-label="回合分析狀態">
      <div class="rally-status__nav-group" aria-label="切換回合">
        <button
          type="button"
          class="rally-status__nav"
          :disabled="!rallyStatus?.previousRallyId"
          aria-label="上一回合"
          @click="navigateRally(rallyStatus?.previousRallyId ?? null)"
        >
          <ChevronLeft :size="18" /><span>上一回合</span>
        </button>
        <button
          type="button"
          class="rally-status__nav rally-status__nav--next"
          :disabled="!rallyStatus?.nextRallyId"
          aria-label="下一回合"
          @click="navigateRally(rallyStatus?.nextRallyId ?? null)"
        >
          <span>下一回合</span><ChevronRight :size="18" />
        </button>
      </div>
      <div class="rally-status__identity">
        <strong>{{
          rallyStatus
            ? `第 ${rallyStatus.setNumber} 局 · 回合 ${rallyStatus.rallyOrdinal}`
            : '載入回合'
        }}</strong
        ><span>{{
          rallyStatus?.analysisState === 'mapped'
            ? '球員識別完成'
            : rallyStatus
              ? '分析完成'
              : '同步中'
        }}</span>
      </div>
      <button
        type="button"
        class="rally-status__timeline"
        :class="{ active: timelineDetailsOpen }"
        :aria-expanded="timelineDetailsOpen"
        aria-label="詳細擊球紀錄"
        @click="timelineDetailsOpen = true"
      >
        <ListTree :size="18" /><span>擊球明細</span>
      </button>
    </footer>
  </div>
</template>

<style>
body.coach-viewport-body {
  height: 100dvh;
  overflow: hidden;
}
</style>

<style scoped>
.coach-shell {
  width: 100%;
  height: 100dvh;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  overflow: hidden;
  background: var(--paper);
  color: var(--ink);
}
.coach-toolbar {
  position: relative;
  z-index: 40;
  height: calc(56px + env(safe-area-inset-top));
  box-sizing: border-box;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: env(safe-area-inset-top) max(16px, env(safe-area-inset-right)) 0
    max(8px, env(safe-area-inset-left));
  background: var(--ink);
  color: var(--chalk);
}
.coach-toolbar a {
  color: inherit;
  text-decoration: none;
}
.coach-toolbar a:focus-visible,
.rally-status button:focus-visible {
  outline: 3px solid var(--ball) !important;
  outline-offset: -3px;
}
.coach-toolbar__back {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
}
.coach-toolbar__brand {
  min-height: 44px;
  display: flex;
  align-items: center;
  padding: 0 8px;
  font-family: var(--figures);
  font-size: 1.1rem;
  font-stretch: 106%;
  font-weight: 700;
}
.coach-toolbar__title {
  overflow: hidden;
  font-size: 0.95rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.coach-tabs {
  align-self: stretch;
  display: flex;
}
.coach-tabs a {
  position: relative;
  min-width: 72px;
  display: grid;
  place-items: center;
  color: var(--mist);
  font-size: 0.98rem;
  font-weight: 600;
}
.coach-tabs a[aria-current] {
  color: var(--chalk);
}
.coach-tabs a[aria-current]::after {
  position: absolute;
  right: 12px;
  bottom: 0;
  left: 12px;
  height: 2px;
  background: var(--chalk);
  content: '';
}
.coach-toolbar__actions {
  min-width: 110px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
}
.coach-toolbar__actions a {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  padding: 0 12px;
  font-size: 0.92rem;
  font-weight: 650;
}
.coach-toolbar__director {
  gap: 8px;
  border-radius: 4px;
  background: #ffffff1a;
  white-space: nowrap;
}
.coach-content {
  min-height: 0;
  overflow: hidden;
}
.coach-content__inner {
  width: min(100%, 1280px);
  min-height: 100%;
  box-sizing: border-box;
  margin: 0 auto;
  padding: 24px max(22px, env(safe-area-inset-right)) 32px max(22px, env(safe-area-inset-left));
}
.coach-shell--match .coach-content__inner {
  width: 100%;
  max-width: none;
}
.coach-content__inner--fixed,
.coach-content--replay .coach-content__inner {
  height: 100%;
  min-height: 0;
  padding: 0;
}
.coach-content__scroll {
  width: 100%;
  height: 100%;
  min-height: 0;
}
.rally-status {
  position: relative;
  z-index: 40;
  min-height: calc(56px + env(safe-area-inset-bottom));
  box-sizing: border-box;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
  padding: 0 max(12px, env(safe-area-inset-right)) env(safe-area-inset-bottom)
    max(12px, env(safe-area-inset-left));
  border-top: 1px solid var(--rule);
  background: var(--paper);
}
.rally-status button {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 14px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 0.95rem;
  font-weight: 700;
}
.rally-status button:hover:not(:disabled),
.rally-status button.active {
  background: var(--shade);
}
.rally-status button:disabled {
  opacity: 0.35;
}
.rally-status__nav-group {
  display: inline-flex;
}
.rally-status__identity {
  min-width: 0;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 12px;
}
.rally-status__identity strong {
  overflow: hidden;
  font-size: 0.98rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rally-status__identity span {
  color: var(--slate);
  font-size: 0.86rem;
  white-space: nowrap;
}
@media (max-width: 860px) {
  .coach-tabs a {
    min-width: 58px;
  }
  .coach-toolbar__actions {
    min-width: 0;
  }
  .rally-status__nav span,
  .rally-status__timeline span {
    display: none;
  }
}
@media (max-width: 620px) {
  .coach-shell--match .coach-toolbar__title,
  .coach-shell--match .coach-toolbar__actions {
    display: none;
  }
  .coach-toolbar {
    grid-template-columns: auto 1fr;
  }
}
</style>
