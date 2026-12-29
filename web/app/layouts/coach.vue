<script setup lang="ts">
const route = useRoute()
const matchId = computed(() => {
  const id = route.params.matchId
  return typeof id === 'string' && id !== 'new' ? id : ''
})
useMatchKits(matchId)
const page = computed(() => (matchId.value ? (route.path.split('/')[3] ?? '') : ''))
const isReplay = computed(() => page.value === 'replay')
/** These pages fill the screen and scroll inside; the others are one long sheet. */
const fills = computed(
  () =>
    ['/', '/experiments/compare', '/control', '/matches/new'].includes(route.path) ||
    ['live', 'players', 'stats', 'replay', 'setup'].includes(page.value),
)

useHead({ bodyAttrs: { class: 'coach-viewport-body' } })

/** After a change of page a reader starts at its heading instead of the top of the document. */
const content = useTemplateRef<HTMLElement>('content')
let focusTimer: ReturnType<typeof setTimeout> | undefined
/** Waits until the old page has faded out and the new one stands. */
const FOCUS_AFTER_MS = 200
watch(
  () => route.path,
  () => {
    clearTimeout(focusTimer)
    focusTimer = setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      content.value?.querySelector<HTMLElement>('h1[tabindex]')?.focus({ preventScroll: true })
    }, FOCUS_AFTER_MS)
  },
)
onBeforeUnmount(() => clearTimeout(focusTimer))
</script>

<template>
  <div class="coach-shell surface-dark">
    <AppInstallBanner />
    <MatchBar v-if="matchId" :match-id="matchId" :class="{ 'behind-film': isReplay }" />
    <header v-else class="surface-dark home-bar">
      <NuxtLink to="/" class="home-bar__brand" aria-label="VollyAI 場次列表">VollyAI</NuxtLink>
      <div class="home-bar__actions">
        <AppConnectionStatus />
        <UiButton v-if="route.path === '/control'" variant="ghost" to="/">場次</UiButton>
        <UiButton v-else variant="ghost" to="/control">控制台</UiButton>
        <AppSessionButton />
      </div>
    </header>
    <main ref="content" class="coach-content">
      <slot v-if="fills" />
      <UiScrollArea v-else class="coach-content__scroll"
        ><div class="coach-content__inner"><slot /></div
      ></UiScrollArea>
    </main>
    <ReplayBar v-if="isReplay" :match-id="matchId" />
  </div>
</template>

<style>
body.coach-viewport-body {
  height: 100dvh;
  overflow: hidden;
}
/* Shared by the coach pages: a heading for readers only. */
.coach-content .page-heading {
  outline: 0;
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  margin: 0;
  clip-path: inset(50%);
}
</style>

<style scoped>
.coach-shell {
  width: 100%;
  height: 100dvh;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  overflow: hidden;
  background: var(--bg);
  color: var(--text);
}
.home-bar {
  position: relative;
  z-index: var(--z-bar);
  height: calc(var(--bar) + env(safe-area-inset-top));
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: env(safe-area-inset-top) max(var(--s2), env(safe-area-inset-right)) 0
    max(var(--s3), env(safe-area-inset-left));
  background: var(--bg);
}
.home-bar__brand {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  padding: 0 10px;
  color: inherit;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-stretch: 106%;
  font-weight: var(--weight-figure);
  text-decoration: none;
}
.home-bar__actions {
  display: flex;
  align-items: center;
  gap: var(--s1);
}
.home-bar__actions :deep(.ui-button) {
  color: var(--text);
}
.coach-content {
  position: relative;
  min-height: 0;
  overflow: hidden;
}
/* The film alone, on a phone held sideways. */
.coach-shell:has(.cinema) > :is(.coach-toolbar, .rally-status) {
  display: none;
}
/* On a phone the ways through the match lie under the thumb and the page starts at the top. */
@media (max-width: 760px) {
  .coach-shell {
    display: flex;
    flex-direction: column;
  }
  .coach-shell > .coach-toolbar {
    order: 1;
  }
  .coach-shell > .behind-film {
    display: none;
  }
  .coach-content {
    flex: 1;
  }
  .coach-shell:has(> .coach-toolbar) .coach-content {
    padding-top: env(safe-area-inset-top);
  }
}
.coach-content__scroll {
  width: 100%;
  height: 100%;
  min-height: 0;
}
.coach-content__inner {
  width: min(100%, 1280px);
  min-height: 100%;
  box-sizing: border-box;
  margin: 0 auto;
  padding: var(--s5) max(var(--gutter), env(safe-area-inset-right)) var(--s6)
    max(var(--gutter), env(safe-area-inset-left));
}
</style>
