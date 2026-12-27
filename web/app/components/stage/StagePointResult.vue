<script setup lang="ts">
import type { Side } from '~/utils/stageHighlights'
import type { StageScore } from '~/utils/stagePresentation'

import { POINT_RESULT_MS } from '~/utils/pointPlay'

defineProps<{ score: StageScore; winner: Side; left: Side }>()
const shown = ref(true)
useStageGate().busy(() => shown.value)
const timer = setTimeout(() => (shown.value = false), POINT_RESULT_MS)
onBeforeUnmount(() => clearTimeout(timer))
</script>
<template>
  <StagePlace v-if="shown" :places="['bottom']" :order="0" :smallest="0.72">
    <PointStrip :score="score" :winner="winner" :left="left" />
  </StagePlace>
</template>
