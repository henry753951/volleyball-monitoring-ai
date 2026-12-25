<script setup lang="ts">
import type { CoachRally } from '~/lib/coachDomain'

/** Says for a moment which rally begins, so a change of the picture is never a riddle. */
const props = defineProps<{ rally: CoachRally | null; playing: boolean; round?: number }>()
const SHOWN_MS = 2_800
const shown = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  [() => props.rally?.id, () => props.playing, () => props.round],
  ([id, playing]) => {
    clearTimeout(timer)
    shown.value = Boolean(id && playing)
    if (shown.value) timer = setTimeout(() => (shown.value = false), SHOWN_MS)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <Transition name="rally-title">
    <div v-if="shown && rally" :key="rally.id" class="rally-title" role="status" data-copy="box">
      <small data-copy>第 {{ rally.display_set_number }} 局</small>
      <strong data-copy>第 {{ rally.display_ordinal }} 球</strong>
    </div>
  </Transition>
</template>

<style scoped>
.rally-title {
  position: absolute;
  z-index: 3;
  top: 50%;
  left: 2.9%;
  display: grid;
  padding: 0.35em 0.7em 0.45em;
  border-left: 0.09em solid var(--ball);
  border-radius: 3px;
  background: #14171cf2;
  color: var(--chalk);
  font-size: var(--title-size, 72px);
  line-height: 1.1;
}
.rally-title small {
  color: #c3cad3;
  font-size: 0.45em;
}
.rally-title-enter-active,
.rally-title-leave-active {
  transition:
    opacity 0.25s ease-out,
    transform 0.25s ease-out;
}
.rally-title-enter-from,
.rally-title-leave-to {
  opacity: 0;
  transform: translateX(-24px);
}
</style>
