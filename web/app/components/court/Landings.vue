<script setup lang="ts">
import { computed, ref } from 'vue'
import CourtZones from './Zones.vue'
import UiTabs from '../ui/Tabs.vue'
import { useLocalStorage } from '@vueuse/core'
import { ArrowDown, ArrowUp } from 'lucide-vue-next'
import { busiestZone, ENOUGH_BALLS, isIn, zoneName, type ZoneSpot } from '~/utils/court/courtZones'

/** The zones with what can be read from them, and a few ways to look at the same balls. */
const props = defineProps<{
  spots: readonly ZoneSpot[]
  color: string
  facing?: 'hitter' | 'defender'
  active?: string | null
  /** Every ball here won the rally, so there is nothing to narrow. */
  allWon?: boolean
  /** The names beyond the net and on this side, in the colours of the teams. */
  hitter?: { name: string; color: string }
  defender?: { name: string; color: string }
}>()
const emit = defineEmits<{ pick: [id: string]; focus: [id: string | null] }>()
const size = useLocalStorage('vollyai-zone-size', '3', { initOnMounted: true })
const SIZES = [
  { value: '3', label: '九格' },
  { value: '6', label: '細格' },
]
const only = ref('all')
const ONLY = [
  { value: 'all', label: '全部' },
  { value: 'won', label: '得分球' },
]
const shown = computed(() =>
  only.value === 'won' && !props.allWon ? props.spots.filter(spot => spot.won) : props.spots,
)
const inside = computed(() => shown.value.filter(isIn).length)
const top = computed(() => busiestZone(shown.value))
</script>

<template>
  <div class="landings">
    <div class="landings__half" :class="facing">
      <p v-if="hitter" class="landings__from" :style="{ '--kit': hitter.color }">
        <component :is="facing === 'defender' ? ArrowDown : ArrowUp" :size="18" />
        <span>{{ hitter.name }}</span> 打過來
      </p>
      <CourtZones
        class="landings__court"
        :spots="shown"
        :size="size === '6' ? 6 : 3"
        :color="color"
        :facing="facing"
        :active="active"
        :marked="top"
        @pick="emit('pick', $event)"
        @focus="emit('focus', $event)"
      />
      <p v-if="defender" class="landings__to">
        <i :style="{ background: defender.color }" /><span>{{ defender.name }}</span> 的半場
      </p>
    </div>
    <div class="landings__side">
      <div class="landings__say">
        <template v-if="top">
          <b>{{ Math.round(top.share * 100) }}%</b>
          <strong>{{ allWon ? '最常丟分' : '最常打到' }}<br />{{ zoneName(top) }}</strong>
          <small>{{ inside }} 球裡有 {{ top.count }} 球</small>
        </template>
        <template v-else>
          <strong>{{ inside < ENOUGH_BALLS ? '球數還太少' : '落點很平均' }}</strong>
          <small>{{
            inside < ENOUGH_BALLS
              ? `只有 ${inside} 球，滿 ${ENOUGH_BALLS} 球才看得出來`
              : `${inside} 球，沒有特別集中的地方`
          }}</small>
        </template>
        <small v-if="shown.length > inside">另外 {{ shown.length - inside }} 球出界</small>
      </div>
      <UiTabs v-model="size" as="filter" fill :options="SIZES" aria-label="格子大小" />
      <UiTabs v-if="!allWon" v-model="only" as="filter" fill :options="ONLY" aria-label="哪些球" />
    </div>
  </div>
</template>

<style scoped>
.landings {
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 148px;
  align-items: center;
  gap: var(--s4);
  padding: var(--s3) var(--s4) var(--s4) var(--s6);
  box-sizing: border-box;
}
.landings__half {
  max-width: 340px;
  width: 100%;
  display: flex;
  flex-direction: column;
  justify-self: center;
}
/* The one who hits is beyond the net: below for their own view, above for the defender's. */
.landings__half.hitter,
.landings__half:not(.defender) {
  flex-direction: column-reverse;
}
.landings__half p {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
}
.landings__half p span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.landings__half i {
  width: 12px;
  height: 12px;
  flex: none;
}
.landings__half .landings__to {
  height: 36px;
}
/* The near end of the other half: the ball comes from here, over the net. */
.landings__half .landings__from {
  height: 44px;
  box-sizing: border-box;
  justify-content: center;
  padding: 0 var(--s3);
  border-inline: 2px solid #ffffff59;
  background: color-mix(in srgb, var(--kit) 26%, var(--court-floor, #1e2329));
}
.landings__from svg {
  flex: none;
}
.landings__court {
  width: 100%;
}
.landings__side {
  display: grid;
  gap: var(--s2);
}
.landings__say {
  display: grid;
  gap: 4px;
  margin-bottom: var(--s2);
}
.landings__say b {
  font-family: var(--figures);
  font-size: var(--text-3xl);
  font-weight: var(--weight-figure);
  line-height: 1;
}
.landings__say strong {
  font-size: var(--text-base);
  line-height: 1.4;
}
.landings__say small {
  color: var(--text-2);
  font-size: var(--text-sm);
}
/* No room beside the court: what it says and the choices go below it. */
@container (max-width: 460px) {
  .landings {
    grid-template-columns: minmax(0, 1fr);
    padding: 0 var(--s4) var(--s3);
  }
  .landings__half {
    max-width: 260px;
  }
  .landings__side {
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  }
  .landings__say {
    grid-column: 1 / -1;
    margin: 0;
  }
  .landings__say br {
    display: none;
  }
}
/* A low window: the whole half and the one who hits are in sight together. */
@container (max-width: 460px) {
  @media (max-height: 640px) {
    .landings__half {
      max-width: 200px;
    }
    .landings__half .landings__to {
      height: 28px;
    }
    .landings__half .landings__from {
      height: 34px;
    }
  }
}
</style>
