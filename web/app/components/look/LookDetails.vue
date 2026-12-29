<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useLookParts } from '~/composables/director/useLookParts'
import type { LookState } from '~/composables/director/useLook'
import type { StageLayers } from '~/lib/stage/stageLink'
import type { MotionOptions } from '~/utils/replay/motionLayers'
import {
  directorViews,
  lookPlaces,
  lookReplay,
  replayRates,
  toggleLook,
  type LookKey,
} from '~/utils/director/scenarios'
import LookToggle from './LookToggle.vue'

/** Every detail of a look, the same list on each page. */
const props = defineProps<{
  state: LookState
  /** Switches that already stand next to it. */
  without?: readonly LookKey[]
  /** One kind of settings at a time, where there is no room to scroll. */
  tabbed?: boolean
  /** Only how and where: the results have a panel of their own, the first pass a step above. */
  plain?: boolean
}>()
const look = computed(() => props.state.look.value)
const motion = computed(() => look.value.motion)
const scope = props.state.scope
const stage = scope === 'stage'
const { groups, off, view } = useLookParts(props.state, () => props.without)
const adjust = (change: Partial<MotionOptions>, slider?: string) =>
  props.state.edit({ ...look.value, motion: { ...motion.value, ...change } }, slider)
const place = (key: string, value: string) =>
  props.state.edit({
    ...look.value,
    layers: { ...look.value.layers, [key]: value } as typeof look.value.layers,
  })
const placeOf = (key: keyof StageLayers) => String(look.value.layers[key])
const slots = defineSlots<{
  default?: () => unknown
  data?: () => unknown
  /** On a phone also what a computer has in a row under the film. */
  scene?: () => unknown
}>()
const emit = defineEmits<{ page: [name: string] }>()
/** The film has no camera to turn; there the layers come first. */
const pages = computed(() =>
  (stage
    ? ['播放', '圖層', '球員', '位置']
    : [
        ...(slots.scene ? ['畫面'] : []),
        '圖層',
        '球員',
        ...(view.value === 'video' ? [] : ['鏡頭']),
        ...(slots.data ? ['數值'] : []),
      ]
  ).map(value => ({ value, label: value })),
)
const page = ref(pages.value[0]!.value)
watch(pages, list => {
  if (!list.some(item => item.value === page.value)) page.value = list[0]!.value
})
watch(page, value => emit('page', value))
const shows = (name: string) => !props.tabbed || page.value === name
const rates = replayRates.map(rate => ({ value: String(rate), label: `${rate}×` }))
</script>

<template>
  <div class="look-details">
    <UiTabs v-if="tabbed" v-model="page" as="filter" fill :options="pages" aria-label="設定" />
    <div v-if="$slots.scene" v-show="shows('畫面')"><slot name="scene" /></div>
    <section v-if="scope !== 'annotation'" v-show="shows(stage ? '播放' : page)" aria-label="播放">
      <LookToggle
        v-if="!plain"
        v-show="stage || shows('圖層')"
        label="AI 圖層"
        :on="look.layers.on"
        :aria-keyshortcuts="stage ? 'a' : undefined"
        @click="state.edit({ ...look, layers: { ...look.layers, on: !look.layers.on } })"
      />
      <template v-if="stage">
        <div v-if="!plain" class="row" :inert="off">
          <span>第一次</span
          ><UiTabs
            :model-value="view"
            as="filter"
            :options="directorViews"
            aria-label="第一次播放畫面"
            @update:model-value="adjust({ view: $event as MotionOptions['view'] })"
          />
        </div>
        <div class="row" :inert="off || lookReplay(look, scope) === 'off'">
          <span>重播速度</span
          ><UiTabs
            :model-value="String(motion.rate)"
            as="filter"
            :options="rates"
            aria-label="重播速度"
            @update:model-value="adjust({ rate: Number($event) })"
          />
        </div>
      </template>
      <div
        v-if="view !== 'video'"
        v-show="stage || shows('鏡頭')"
        class="parts"
        :inert="off"
        role="group"
        aria-label="鏡頭"
      >
        <LookToggle label="放大" :on="motion.zoom" @click="adjust({ zoom: !motion.zoom })" />
        <LookToggle
          v-if="view !== 'follow'"
          label="自動運鏡"
          :on="motion.autoOrbit !== false"
          @click="adjust({ autoOrbit: motion.autoOrbit === false })"
        />
        <label v-if="view !== 'follow'" class="angle"
          >角度<input
            type="range"
            aria-label="環繞角度"
            min="-180"
            max="180"
            step="1"
            :value="motion.angle"
            @input="
              adjust(
                { angle: ($event.target as HTMLInputElement).valueAsNumber, autoOrbit: false },
                'angle',
              )
            "
          /><output>{{ motion.angle }}°</output></label
        >
      </div>
    </section>
    <section
      v-for="group in plain ? [] : groups"
      v-show="shows(group.name === '球員' ? '球員' : '圖層')"
      :key="group.name"
      :aria-label="group.name"
    >
      <h3>{{ group.name }}</h3>
      <div class="parts">
        <LookToggle
          v-for="part in group.parts"
          :key="part.key"
          :label="part.label"
          :on="part.on"
          :lit="part.lit"
          :disabled="!part.usable"
          @click="state.edit(toggleLook(look, part.key, scope))"
        />
      </div>
    </section>
    <section v-if="stage" v-show="shows('位置')" aria-label="位置">
      <h3 v-if="!tabbed && !plain">位置</h3>
      <div v-for="item in lookPlaces" :key="item.key" class="row" :inert="off">
        <span>{{ item.label }}</span
        ><UiTabs
          :model-value="placeOf(item.key)"
          as="filter"
          :options="item.options"
          :aria-label="item.label"
          @update:model-value="place(item.key, $event)"
        />
      </div>
    </section>
    <div v-if="$slots.default" v-show="shows(stage ? '播放' : '球員')"><slot /></div>
    <div v-if="$slots.data && page === '數值'"><slot name="data" /></div>
  </div>
</template>

<style scoped>
.look-details {
  container-type: inline-size;
  min-width: 0;
  display: grid;
  gap: var(--s3);
  font-size: var(--text-sm);
}
section {
  min-width: 0;
}
h3,
.look-details :slotted(h3) {
  margin: 0;
  padding: 0 7px 2px;
  color: var(--text-2);
  font-size: var(--text-xs);
  font-weight: var(--weight-strong);
}
.parts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
}
.row,
.look-details :slotted(.row) {
  min-height: 38px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 var(--s2);
  padding-left: 7px;
}
.look-details :deep(.ui-tabs__trigger) {
  min-height: 25px;
  padding: 0 9px;
}
[inert] {
  opacity: 0.4;
}
.angle {
  grid-column: 1 / -1;
  min-height: 34px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 0 7px;
}
.angle input {
  min-width: 60px;
  flex: 1;
  accent-color: var(--fill);
}
.angle output {
  min-width: 5ch;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
/* In a wide place the groups stand side by side. */
@container (min-width: 700px) {
  .parts {
    grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
  }
}
@media (pointer: coarse) {
  .row {
    min-height: 46px;
  }
  .look-details :deep(.ui-tabs__trigger) {
    min-height: 38px;
  }
}
</style>
