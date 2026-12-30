<script setup lang="ts">
import type { StagePlayerCard } from '~/utils/stage/stagePresentation'

/** What was counted of a player; what they never did is left out. */
const props = defineProps<{ player: StagePlayerCard; points: number }>()
const stats = computed(() =>
  [
    { label: '得分', value: props.points },
    { label: '殺球', value: props.player.spikes },
    { label: '舉球', value: props.player.sets },
    { label: '發球', value: props.player.serves },
    { label: '接球', value: props.player.receives },
  ].filter(stat => stat.value),
)
</script>

<template>
  <dl v-if="stats.length">
    <div v-for="stat in stats" :key="stat.label">
      <dt>{{ stat.label }}</dt>
      <dd>{{ stat.value }}</dd>
    </div>
  </dl>
</template>

<style scoped>
dl {
  position: absolute;
  bottom: 70px;
  left: 110px;
  display: flex;
  gap: 76px;
  margin: 0;
  animation: rise var(--board-in) 0.18s both;
}
dt {
  color: #c3cad3;
  font-size: 28px;
  font-weight: 550;
}
dd {
  margin: 4px 0 0;
  font-size: 104px;
  font-stretch: 92%;
  font-weight: 760;
  line-height: 1;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
