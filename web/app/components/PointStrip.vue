<script setup lang="ts">
import { POINT_RESULT_MS } from '~/utils/pointPlay'
import type { Side } from '~/utils/stageHighlights'
import type { StageScore } from '~/utils/stagePresentation'

const props = defineProps<{ score: StageScore; winner: Side; left: Side }>()
const order = computed<Side[]>(() => (props.left === 'home' ? ['home', 'away'] : ['away', 'home']))
</script>
<template>
  <div class="point-result" :style="{ animationDuration: POINT_RESULT_MS + 'ms' }">
    <div v-for="side in order" :key="side" :class="[side, { won: side === winner }]">
      <strong>{{ score[side].points }}</strong>
      <StageFit :text="score[side].team.name" :width="245" :size="42" :weight="720" />
      <b v-if="side === winner">得分</b>
    </div>
  </div>
</template>

<style scoped>
.point-result {
  display: flex;
  gap: 3px;
  box-sizing: border-box;
  color: #fff;
  font-variant-numeric: tabular-nums;
  animation: point ease both;
}
.point-result > div {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  box-sizing: border-box;
  width: 512px;
  padding-inline: 0;
  height: 98px;
  display: flex;
  align-items: center;
  gap: 22px;
  background: #0b0d10ec;
  color: #d2dae3;
  border-inline-end: 12px solid var(--kit);
}
.point-result > .away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.point-result > :first-child {
  justify-content: flex-end;
  border-left: 12px solid var(--kit);
  border-right: 0;
}
.point-result > :first-child strong {
  order: 1;
}
.point-result strong {
  display: grid;
  place-items: center;
  min-width: 110px;
  height: 100%;
  font-size: 62px;
}
.point-result .won {
  color: var(--chalk, #fff);
}
.won strong {
  color: var(--kit-ink);
  background: var(--kit);
}
.won b {
  font-size: 30px;
  white-space: nowrap;
}
@keyframes point {
  0%,
  100% {
    opacity: 0;
    transform: translateY(10px);
  }
  11%,
  86% {
    opacity: 1;
    transform: translateY(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .point-result {
    animation: none;
  }
}
</style>
