<script setup lang="ts">
import { computed, ref, watch } from 'vue'

/**
 * The ball beside the team that serves. It lies still; when the serve goes over it flies to the
 * other row, and at the serve itself it spins once.
 */
const props = defineProps<{ side: 'home' | 'away'; served: number }>()
const turns = ref(0)
const flights = ref(0)
watch(
  () => props.side,
  () => {
    turns.value += 1
    flights.value += 1
  },
)
watch(
  () => props.served,
  () => (turns.value += 2),
)
const row = computed(() => (props.side === 'home' ? 0 : 1))
</script>

<template>
  <div class="serve" :style="{ '--row': row }" role="img" :aria-label="`發球`">
    <div :key="flights" :class="{ hop: flights > 0 }">
      <StageBall :size="28" :style="{ transform: `rotate(${turns * 360}deg)` }" />
    </div>
  </div>
</template>

<style scoped>
.serve {
  position: absolute;
  top: 13px;
  left: 0;
  width: 28px;
  height: 28px;
  transform: translateY(calc(var(--row) * 56px));
  transition: transform 0.56s cubic-bezier(0.3, 1.5, 0.5, 1);
  animation: in 0.34s cubic-bezier(0.2, 1.5, 0.4, 1) both;
}
/* Out to the side and back while it changes rows: a small bow instead of a lift. */
.hop {
  animation: hop 0.56s cubic-bezier(0.4, 0, 0.4, 1);
}
.ball {
  transition: transform 0.8s cubic-bezier(0.2, 0.7, 0.2, 1);
}
@keyframes in {
  from {
    opacity: 0;
    scale: 0.4;
  }
}
@keyframes hop {
  40% {
    transform: translateX(15px) scale(1.12);
  }
}
@media (prefers-reduced-motion: reduce) {
  .serve,
  .hop,
  .ball {
    transition: none;
    animation: none;
  }
}
</style>
