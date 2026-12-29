<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
import { NO_SET, type PairGroup } from '~/utils/scout/scoutReport'

/** Who plays with whom, as it happens on the court: one number passes to the other. */
const props = defineProps<{
  group: PairGroup
  number: string
  side: 'home' | 'away'
  playerOf: (id: string) => { jersey: string; name: string } | null
}>()
const emit = defineEmits<{ pick: [partner: string] }>()
const title = computed(
  () =>
    ({
      from: `誰舉球給 ${props.number} 號`,
      to: `${props.number} 號舉球給誰`,
      after: `${props.number} 號接發後，誰舉球`,
      meant: `舉給 ${props.number} 號，但由別人攻擊`,
    })[props.group.role],
)
/** The ball goes from left to right; the player of the page stands where they are in it. */
const ownFirst = computed(() => props.group.role === 'to' || props.group.role === 'after')
const FIRST = 4
const all = ref(false)
const shown = computed(() => props.group.known.slice(0, all.value ? undefined : FIRST))
const most = computed(() => Math.max(1, ...props.group.known.map(pair => pair.rows.length)))
</script>

<template>
  <section class="pairs">
    <header>
      <h3>{{ title }}</h3>
      <p>接發後的第一波進攻</p>
    </header>
    <button
      v-for="pair in shown"
      :key="pair.partner"
      type="button"
      class="pair"
      @click="emit('pick', pair.partner)"
    >
      <span class="pair__way">
        <CoachStatsShirt
          :number="ownFirst ? number : (playerOf(pair.partner)?.jersey ?? '?')"
          :side="ownFirst ? null : side"
        />
        <ArrowRight
          :size="20"
          :stroke-width="1.5 + (2.5 * pair.rows.length) / most"
          aria-hidden="true"
        />
        <CoachStatsShirt
          :number="ownFirst ? (playerOf(pair.partner)?.jersey ?? '?') : number"
          :side="ownFirst ? side : null"
        />
      </span>
      <span class="pair__name">{{ playerOf(pair.partner)?.name ?? '名單已變更' }}</span>
      <span class="pair__count"
        ><b>{{ pair.rows.length }}</b> 球<small v-if="pair.won + pair.lost"
          >攻擊成功 {{ pair.won }}</small
        ></span
      >
    </button>
    <button v-if="group.known.length > shown.length" type="button" class="more" @click="all = true">
      再看 {{ group.known.length - shown.length }} 人
    </button>
    <button
      v-for="pair in group.rest"
      :key="pair.partner"
      type="button"
      class="more"
      @click="emit('pick', pair.partner)"
    >
      {{
        pair.partner === NO_SET
          ? `另外 ${pair.rows.length} 球沒有舉球`
          : `另外 ${pair.rows.length} 球看不出是誰`
      }}
    </button>
  </section>
</template>

<style scoped>
.pairs {
  min-width: 0;
}
.pairs header {
  min-height: 50px;
  display: grid;
  align-content: center;
}
.pairs h3 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  line-height: 1.35;
}
.pairs p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-sm);
}
.pairs button {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.pair {
  min-height: 58px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s2) 0 0;
  border-bottom: 1px solid var(--line) !important;
}
.pairs button:active {
  background: var(--surface);
}
.pair__way {
  display: flex;
  align-items: center;
  gap: 5px;
}
.pair__way svg {
  color: var(--text-2);
}
.pair__name {
  overflow: hidden;
  font-size: var(--text-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pair__count {
  display: grid;
  grid-template-columns: auto auto;
  align-items: baseline;
  justify-content: end;
  column-gap: 4px;
  font-size: var(--text-sm);
}
.pair__count b {
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
  text-align: right;
}
.pair__count small {
  grid-column: 1 / -1;
  color: var(--text-2);
  font-size: var(--text-xs);
}
.pairs .more {
  min-height: var(--tap);
  color: var(--text-2);
  font-size: var(--text-sm);
}
</style>
