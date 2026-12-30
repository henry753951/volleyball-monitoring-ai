<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import type { ShownScore } from '~/lib/stage/stageLink'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import { shownScoreOf, withShownScore } from '~/utils/stage/shownScore'
import { stageSets, stageTeams } from '~/utils/stage/stagePresentation'

/** The score on the big screen, typed in by hand. The analysis and its score stay as they are. */
const props = defineProps<{ match: CoachMatchState['match']; desk: DirectorDesk }>()
const score = computed(() => props.desk.link.cue.value.score as ShownScore | null)
const open = ref(score.value !== null)
const teams = computed(() => stageTeams(props.match))
const counted = computed(() => stageSets(props.match))
/** The set after the last one is often there already, without a point. */
const begun = (set: { number: number; home: number; away: number }) =>
  set.number === 1 || set.home + set.away > 0
const shown = computed(() => stageSets(withShownScore(props.match, score.value)).filter(begun))
const MOST = 99
function change(index: number, side: 'home' | 'away', input: HTMLInputElement) {
  const set = shown.value[index]
  const value = Number(input.value)
  if (!set || input.value === '' || !Number.isInteger(value) || value < 0 || value > MOST) {
    input.value = String(set?.[side] ?? 0)
    return
  }
  props.desk.setScore(
    shownScoreOf(props.match, score.value, {
      number: set.number,
      home: set.home,
      away: set.away,
      [side]: value,
    }),
  )
}
</script>

<template>
  <section class="score" :class="{ changed: score }" data-own-enter>
    <button type="button" class="score__open" :aria-expanded="open" @click="open = !open">
      進階<b v-if="score">比分已覆寫</b><ChevronDown :size="14" aria-hidden="true" />
    </button>
    <div v-if="open" class="score__sets">
      <p>
        <span>大螢幕比分</span><small>{{ teams?.home.name }}</small
        ><small>{{ teams?.away.name }}</small>
      </p>
      <label v-for="(set, index) in shown" :key="set.number">
        <span>第 {{ set.number }} 局</span>
        <input
          v-for="side in ['home', 'away'] as const"
          :key="side"
          type="number"
          inputmode="numeric"
          min="0"
          :max="MOST"
          :value="set[side]"
          :class="{ own: set[side] !== counted[index]?.[side] }"
          :aria-label="`第 ${set.number} 局 ${teams?.[side].name} 的分數`"
          @change="change(index, side, $event.target as HTMLInputElement)"
        />
      </label>
      <UiButton v-if="score" size="sm" variant="secondary" @click="desk.setScore(null)"
        >改回分析的比分</UiButton
      >
    </div>
  </section>
</template>

<style scoped>
.score {
  display: grid;
  gap: var(--s2);
  justify-items: start;
}
.score__open {
  height: 30px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--r2);
  background: none;
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-sm);
  cursor: pointer;
}
.score__open:hover,
.score__open[aria-expanded='true'] {
  background: var(--surface-2);
  color: var(--text);
}
.score__open[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.score__open b {
  color: var(--warn);
}
.score__sets {
  width: 100%;
  display: grid;
  gap: 6px;
  justify-items: start;
}
p,
label {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 76px 76px;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--text-sm);
}
small {
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-xs);
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}
input {
  width: 100%;
  height: 34px;
  box-sizing: border-box;
  border: 1px solid var(--line);
  border-radius: var(--r2);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-family: var(--figures);
  font-size: var(--text-md);
  text-align: center;
  user-select: text;
}
input.own {
  border-color: var(--warn);
}
input:focus-visible {
  outline: 2px solid var(--focus);
}
</style>
