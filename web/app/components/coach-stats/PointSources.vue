<script setup lang="ts">
/** Where the points of each team came from: one bar for each, and every part opens its balls. */
defineProps<{
  teams: readonly {
    side: 'home' | 'away'
    name: string
    total: number
    earned: number
    parts: { key: string; label: string; count: number }[]
  }[]
}>()
const emit = defineEmits<{ pick: [key: string, side: 'home' | 'away'] }>()
const TONES = ['100%', '82%', '66%', '44%', '26%']
</script>

<template>
  <section class="sources">
    <h3>得分怎麼來的</h3>
    <div v-for="team in teams" :key="team.side" :style="{ '--kit': `var(--${team.side})` }">
      <p>
        <strong>{{ team.name }}</strong
        ><span>{{ team.total }} 分裡，{{ team.earned }} 分是自己打下來的</span>
      </p>
      <div class="sources__bar">
        <template v-for="(part, index) in team.parts" :key="part.key">
          <button
            v-if="part.count"
            type="button"
            :style="{ flexGrow: part.count, '--tone': TONES[index] }"
            @click="emit('pick', part.key, team.side)"
          >
            <i /><b>{{ part.count }}</b
            ><small>{{ part.label }}</small>
          </button>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.sources {
  display: grid;
  gap: var(--s4);
}
.sources h3 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.sources p {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--s3);
  margin: 0 0 6px;
}
.sources p span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.sources__bar {
  display: flex;
  gap: 2px;
}
.sources button {
  min-width: 58px;
  min-height: 64px;
  display: grid;
  flex-basis: 0;
  align-content: start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.sources button:active {
  background: var(--surface-2);
}
.sources i {
  height: 12px;
  margin-bottom: 6px;
  background: color-mix(in srgb, var(--kit) var(--tone), var(--surface-2));
}
.sources b {
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
.sources small {
  color: var(--text-2);
  font-size: var(--text-xs);
  white-space: nowrap;
}
</style>
