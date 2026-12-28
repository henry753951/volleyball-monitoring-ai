<script setup lang="ts">
import type { PointHero } from '~/utils/pointPlay'
import type { Side } from '~/utils/stageHighlights'

/** Whose highlight it is: number, name and what they did, on the colour of the team. */
defineProps<{
  hero: PointHero
  side: Side
  team: string
  /** The name stands on the picture already. */
  known?: boolean
}>()
</script>

<template>
  <div class="plate" :class="side">
    <template v-if="!known">
      <b v-if="hero.player?.jersey">{{ hero.player.jersey }}</b>
      <StageFit :text="hero.player?.name || team" :width="430" :size="42" :weight="700" />
    </template>
    <strong>{{ hero.action }}</strong>
  </div>
</template>

<style scoped>
.plate {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  display: flex;
  align-items: stretch;
  width: max-content;
  height: 78px;
  background: #0b0d10;
  color: #fff;
  font-variant-numeric: tabular-nums;
}
.plate.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.plate > * {
  display: grid;
  place-items: center;
  white-space: nowrap;
}
.plate b {
  min-width: 78px;
  box-sizing: border-box;
  padding: 0 14px;
  background: var(--kit);
  color: var(--kit-ink);
  font-size: 50px;
  font-weight: 800;
}
.plate .fit {
  display: grid;
  padding: 0 28px 0 24px;
}
.plate strong {
  padding: 0 24px;
  background: var(--kit);
  color: var(--kit-ink);
  font-size: 40px;
  font-weight: 820;
}
</style>
