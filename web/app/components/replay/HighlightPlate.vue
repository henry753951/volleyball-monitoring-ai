<script setup lang="ts">
import type { PointHero } from '~/utils/replay/pointPlay'
import type { Side } from '~/utils/stage/stageHighlights'

/** Whose highlight it is: number, name and what they did, on the colour of the team. */
defineProps<{
  hero: PointHero
  side: Side
  team: string
  /** The name stands on the picture already. */
  known?: boolean
  /** Comes with the hit. */
  kmh?: number | null
}>()
</script>

<template>
  <div class="plate" :class="side">
    <b v-if="!known && hero.player?.jersey">{{ hero.player.jersey }}</b>
    <StageFit
      v-if="!known"
      :text="hero.player?.name || team"
      :width="430"
      :size="42"
      :weight="700"
    />
    <strong>{{ hero.action }}</strong>
    <Transition name="fast">
      <span v-if="kmh" class="plate__speed"
        ><em><BitsCountUp :to="kmh" :duration="0.35" /></em><small>km/h</small></span
      >
    </Transition>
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
  background: #0b0d10;
  padding: 0 28px 0 24px;
}
.plate strong {
  padding: 0 24px;
  background: var(--kit);
  color: var(--kit-ink);
  font-size: 40px;
  font-weight: 820;
}
.plate .plate__speed {
  height: 104px;
  display: flex;
  align-items: baseline;
  align-self: flex-end;
  gap: 10px;
  box-sizing: border-box;
  padding: 4px 26px 0 22px;
  background: #fff;
  color: #0b0d10;
}
.plate em {
  min-width: 2ch;
  font-size: 92px;
  font-stretch: 94%;
  font-style: normal;
  font-weight: 860;
  line-height: 1;
  text-align: right;
}
.plate small {
  font-size: 32px;
  font-weight: 700;
}
/* Shoots out from behind the word, like the ball from the hand. */
.fast-enter-active {
  transition: clip-path 260ms cubic-bezier(0.1, 0.9, 0.2, 1);
}
.fast-enter-from {
  clip-path: inset(0 100% 0 0);
}
.fast-enter-to {
  clip-path: inset(0);
}
</style>
