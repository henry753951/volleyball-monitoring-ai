<script setup lang="ts">
import { ChevronDown, SlidersHorizontal } from 'lucide-vue-next'
import { SCENARIO_KEYS, type DirectorDesk } from '~/composables/director/useDirectorDesk'
import {
  lookParts,
  lookReplay,
  lookShows,
  OWN,
  replayChoices,
  toggleLook,
  withReplay,
  type Replay,
} from '~/utils/director/scenarios'
import { lookWhy } from '~/utils/director/lookWhy'
import type { StageAfter } from '~/lib/stage/stageLink'
import { afterChoices, afterFor } from '~/utils/stage/stageAfter'

/**
 * How rallies look. Everything here changes the preview; a take or the red button brings it on air.
 */
const props = defineProps<{
  desk: DirectorDesk
  /** A live source is on, not the match played back. */
  live: boolean
  compact?: boolean
  /** The two teams with the colours they have now. */
  kits?: readonly { side: 'home' | 'away'; name: string; color: string }[]
  /** The picture that is next has settings of its own, and no rally to draw on. */
  folded?: boolean
  /** There is no height for the small pictures of the scenarios. */
  namesOnly?: boolean
}>()
const advanced = defineModel<boolean>('advanced', { required: true })
const {
  look: state,
  link,
  transport,
  control,
  setAutoReplay,
  setColor,
  setCorner,
  setPlayback,
} = props.desk
const { look, pending, changed, apply } = state

const QUICK = { court: 'c', names: 'n', speed: 'v' } as const
const quickKeys = Object.keys(QUICK) as (keyof typeof QUICK)[]
const quick = computed(() =>
  quickKeys.map(key => {
    const part = lookParts('stage').find(item => item.key === key)!
    return { ...part, on: lookShows(look.value, part), shortcut: QUICK[key] }
  }),
)
const replay = computed({
  get: () => lookReplay(look.value, 'stage') as string,
  set: value => state.edit(withReplay(look.value, value as Replay, 'stage')),
})
const off = computed(() => !look.value.layers.on)
const lit = (key: string) => changed.value.some(change => change.key === key)

/* What belongs to the big screen itself and not to a look; it works at once. */
const CORNERS = [
  { value: 'left', label: '左上' },
  { value: 'right', label: '右上' },
  { value: 'off', label: '不顯示' },
]
const corner = computed({
  get: () => (link.cue.value.scorebug ? link.cue.value.corner : 'off') as string,
  set: value => setCorner(value as 'left' | 'right' | 'off'),
})
const kind = computed(() => (transport.value?.kind === 'reel' ? 'reel' : 'rally'))
const after = computed({
  get: () => afterFor(link.cue.value.playback.after, kind.value, props.live) as string,
  set: value => setPlayback({ after: value as StageAfter }),
})
function recolor(side: 'home' | 'away', input: HTMLInputElement) {
  setColor(side, input.value)
  // The keys belong to the desk again.
  input.blur()
}
</script>

<template>
  <section class="desk-look" :class="{ compact, advanced }" aria-label="畫面設定" data-own-enter>
    <header>
      <button
        v-if="off"
        type="button"
        class="title warn"
        @click="state.edit({ ...look, layers: { ...look.layers, on: true } })"
      >
        開啟 AI 圖層
      </button>
      <strong v-else class="title">畫面</strong>
      <Transition name="fade">
        <button v-if="pending" type="button" class="apply" aria-keyshortcuts="s" @click="apply">
          直接套用
        </button>
      </Transition>
      <button type="button" class="more" :aria-expanded="advanced" @click="advanced = !advanced">
        <SlidersHorizontal :size="15" aria-hidden="true" />進階<ChevronDown
          :size="14"
          aria-hidden="true"
        />
      </button>
    </header>

    <LookCards
      v-if="!folded"
      :folded="(advanced || namesOnly) && !compact"
      :state="state"
      :shortcuts="SCENARIO_KEYS"
    />
    <div v-if="compact && !folded" class="replay" :inert="off">
      <span>得分重播</span
      ><UiTabs v-model="replay" as="filter" :options="replayChoices" aria-label="得分重播" />
    </div>
    <Transition name="swap" mode="out-in">
      <div v-if="!advanced && !folded" key="quick" class="quick">
        <UiTooltip v-for="item in quick" :key="item.key" :content="lookWhy[item.key]" :delay="700"
          ><LookToggle
            :label="item.label"
            :on="item.on && !off"
            :lit="lit(item.key)"
            :disabled="off"
            :aria-keyshortcuts="item.shortcut"
            @click="state.edit(toggleLook(look, item.key, 'stage'))"
        /></UiTooltip>
      </div>
      <LookDetails
        v-else-if="advanced"
        key="details"
        class="body"
        :tabbed="compact"
        :plain="!compact"
        :state="state"
      >
        <section class="screen" aria-label="大螢幕">
          <h3 v-if="compact">大螢幕</h3>
          <LookToggle
            v-if="live"
            label="新的一球自動回放"
            :on="link.cue.value.autoReplay"
            @click="setAutoReplay(!link.cue.value.autoReplay)"
          />
          <div class="row">
            <span>角落比分</span
            ><UiTabs v-model="corner" as="filter" :options="CORNERS" aria-label="角落比分" />
          </div>
          <div v-if="kits?.length" class="row">
            <span>隊色</span>
            <div class="kits" title="從球衣自動抓的，改了大螢幕馬上換">
              <label v-for="kit in kits" :key="kit.side"
                ><input
                  type="color"
                  :value="kit.color"
                  :aria-label="`${kit.name} 隊色`"
                  @change="recolor(kit.side, $event.target as HTMLInputElement)"
                />{{ kit.name }}</label
              >
            </div>
          </div>
          <template v-if="compact && (transport?.kind === 'rally' || transport?.kind === 'reel')">
            <div class="row">
              <span>播完後</span
              ><UiTabs
                v-model="after"
                as="filter"
                :options="afterChoices(kind, live)"
                aria-label="播完後"
              />
            </div>
            <UiButton
              v-if="transport.parts > 1"
              variant="secondary"
              @click="control({ action: 'restart' })"
              >從頭播</UiButton
            >
          </template>
        </section>
        <UiButton class="save" variant="secondary" size="sm" @click="state.saveOwn()"
          >存成{{ OWN }}</UiButton
        >
      </LookDetails>
    </Transition>
  </section>
</template>

<style scoped>
.desk-look {
  min-width: 0;
  display: grid;
  gap: var(--s2);
  align-content: start;
}
header {
  position: sticky;
  z-index: 1;
  top: 0;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 4px;
  background: var(--bg);
}
.title {
  margin-right: auto;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
button.title,
.more,
.apply {
  height: 30px;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--r2);
  background: none;
  color: var(--text);
  font: inherit;
  font-size: var(--text-sm);
  white-space: nowrap;
  cursor: pointer;
}
button.title {
  padding: 0 10px 0 4px;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
button.title.warn {
  margin-left: 0;
  padding: 0 10px;
  background: var(--warn);
  color: var(--ink);
  font-size: var(--text-sm);
}
.more {
  color: var(--text-2);
}
.more:hover,
button.title:not(.warn):hover {
  background: var(--surface-2);
  color: var(--text);
}
.apply {
  background: color-mix(in srgb, var(--onair) 26%, transparent);
  box-shadow: inset 0 0 0 1px var(--onair);
  color: var(--text);
  font-weight: var(--weight-strong);
}
:is(.more, .apply, .title):focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}
.quick {
  display: flex;
  justify-content: space-between;
}
@media (max-width: 1100px) {
  .quick > * {
    gap: 5px;
    padding-inline: 4px;
  }
}
.replay {
  min-height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--text-sm);
}
.replay :deep(.ui-tabs__trigger) {
  min-height: 40px;
}
[inert] {
  opacity: 0.4;
}
.kits {
  display: flex;
  gap: 6px;
}
.kits label {
  height: 28px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 10px 0 8px;
  border-radius: 9px;
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-sm);
  cursor: pointer;
}
.kits label:hover {
  background: #ffffff0d;
}
.kits input {
  width: 14px;
  height: 14px;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
.kits input::-webkit-color-swatch-wrapper {
  padding: 0;
}
.kits input::-webkit-color-swatch {
  border: 0;
}
.save {
  justify-self: start;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--t-fast) ease-out;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
.body {
  min-width: 0;
  display: grid;
  gap: var(--s2);
}
.more svg:last-child {
  transition: transform var(--t-base) var(--ease-out);
}
.more[aria-expanded='true'] {
  background: var(--surface-2);
  color: var(--text);
}
.more[aria-expanded='true'] svg:last-child {
  transform: rotate(180deg);
}
/* One leaves quickly, the other opens downwards while its rows follow each other. */
.swap-enter-active {
  transition: opacity 260ms var(--ease-out);
}
.swap-leave-active {
  transition:
    opacity 110ms var(--ease-in),
    transform 110ms var(--ease-in);
}
.swap-enter-from {
  opacity: 0;
}
.swap-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
.swap-enter-active :deep(:is(.row, .look-toggle)) {
  animation: row-down 340ms var(--ease-out) backwards;
}
.swap-enter-active :deep(:nth-child(2)) {
  animation-delay: 35ms;
}
.swap-enter-active :deep(:nth-child(3)) {
  animation-delay: 70ms;
}
.swap-enter-active :deep(:nth-child(n + 4)) {
  animation-delay: 105ms;
}
@keyframes row-down {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .swap-enter-active :deep(:is(.row, .look-toggle)) {
    animation: none;
  }
}
.compact header {
  height: 48px;
}
.compact :is(button.title, .more, .apply) {
  height: 44px;
}
</style>
