<script setup lang="ts">
import { Toaster } from 'vue-sonner'
import 'vue-sonner/style.css'

const route = useRoute()
function layoutOf(path: string) {
  // The big screen and the director's desk fill the window themselves.
  if (/^\/(?:stage|director)\//.test(path)) return false
  if (path === '/login') return 'auth'
  if (path.startsWith('/annotate/')) return 'annotation'
  if (path === '/control' || path.startsWith('/control/')) return 'control'
  return 'coach'
}
const layoutName = computed(() => layoutOf(route.path))
// The two desktop tools keep their dense controls; also reaches what is portalled under <body>.
useHead({
  htmlAttrs: {
    class: () =>
      layoutName.value === 'annotation' || layoutName.value === 'control' ? 'ui-tool' : '',
  },
})
/**
 * A page that still fades out while its layout goes away would put the next page into a layout that
 * is no longer there. Between two layouts the page changes at once.
 */
const crossing = ref(false)
useRouter().beforeEach((to, from) => {
  crossing.value = layoutOf(to.path) !== layoutOf(from.path)
})
const pageTransition = computed(() => {
  if (layoutName.value !== 'coach') return false
  return crossing.value ? { css: false } : { name: 'coach-page', mode: 'out-in' as const }
})
/** Below the bar of the coach pages and the desk: its buttons are what a message asks to press. */
const toastOffset = computed(() =>
  layoutName.value === 'coach' || layoutName.value === false
    ? { top: 'calc(var(--bar) + env(safe-area-inset-top) + 12px)', right: '16px' }
    : undefined,
)
</script>

<template>
  <NuxtLayout :name="layoutName"><NuxtPage :transition="pageTransition" /></NuxtLayout>
  <Toaster
    position="top-right"
    theme="dark"
    rich-colors
    close-button
    :offset="toastOffset"
    :mobile-offset="toastOffset"
  />
</template>

<style>
.coach-page-enter-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.coach-page-leave-active {
  transition: opacity var(--t-press) var(--ease-in);
}
.coach-page-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
.coach-page-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .coach-page-enter-from {
    transform: none;
  }
}
</style>
