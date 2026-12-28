<script setup lang="ts">
import { ChevronLeft, SlidersHorizontal, Undo2 } from 'lucide-vue-next'
import { SCENARIO_KEYS, type DirectorDesk } from '~/composables/useDirectorDesk'
import {
  lookParts,
  lookReplay,
  lookShows,
  OWN,
  replayChoices,
  toggleLook,
  withReplay,
  type Replay,
} from '~/utils/scenarios'
import type { StageAfter } from '~/lib/stageLink'
import { afterChoices, afterFor } from '~/utils/stageAfter'

/**
 * How rallies look. Everything here changes the preview; a take or the red button brings it on air.
 */
const props = defineProps<{
  desk: DirectorDesk
  /** A live source is on, not the match played back. */
  live: boolean
  compact?: boolean
  /** The picture that is next has settings of its own, and no rally to draw on. */
  folded?: boolean
  /** Why the replay will not come. */
  note?: string
}>()
const advanced = defineModel<boolean>('advanced', { required: true })
const { look: state, link, transport, control, setAutoReplay, setCorner, setPlayback } = props.desk
const { look, pending, canUndo, changed, undo, apply } = state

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
</script>

<template>
  <section class="desk-look" :class="{ compact, advanced }" aria-label="畫面設定" data-own-enter>
    <header>
      <button
        v-if="advanced"
        type="button"
        class="title"
        aria-label="返回情境"
        @click="advanced = false"
      >
        <ChevronLeft :size="18" aria-hidden="true" />進階
      </button>
      <button
        v-else-if="off"
        type="button"
        class="title warn"
        @click="state.edit({ ...look, layers: { ...look.layers, on: true } })"
      >
        開啟 AI 圖層
      </button>
      <strong v-else class="title">畫面</strong>
      <Transition name="fade">
        <UiIconButton v-if="canUndo" class="undo" label="復原" aria-keyshortcuts="z" @click="undo"
          ><Undo2 :size="17"
        /></UiIconButton>
      </Transition>
      <Transition name="fade">
        <button v-if="pending" type="button" class="apply" aria-keyshortcuts="s" @click="apply">
          {{ link.connected.value ? '套用到播出' : '套用到預演' }}
        </button>
      </Transition>
      <button v-if="!advanced" type="button" class="more" @click="advanced = true">
        <SlidersHorizontal :size="15" aria-hidden="true" />進階
      </button>
    </header>

    <Transition
      :name="advanced ? 'deeper' : 'back'"
      :duration="{ enter: 440, leave: 90 }"
      mode="out-in"
    >
      <div v-if="!advanced && !folded" key="scenarios" class="body">
        <LookCards :state="state" :shortcuts="SCENARIO_KEYS" />
        <div class="quick">
          <LookToggle
            v-for="item in quick"
            :key="item.key"
            :label="item.label"
            :on="item.on && !off"
            :lit="lit(item.key)"
            :disabled="off"
            :aria-keyshortcuts="item.shortcut"
            @click="state.edit(toggleLook(look, item.key, 'stage'))"
          />
        </div>
        <div class="replay" :class="{ lit: lit('replay') }" :inert="off">
          <span
            >得分重播<small v-if="note">{{ note }}</small></span
          >
          <UiTabs v-model="replay" as="filter" :options="replayChoices" aria-label="得分重播" />
        </div>
      </div>

      <LookDetails
        v-else-if="advanced"
        key="details"
        class="body"
        :state="state"
        :without="compact ? [] : quickKeys"
      >
        <section class="screen" aria-label="大螢幕">
          <h3>大螢幕</h3>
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
  margin-left: -6px;
  padding: 0 10px 0 2px;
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
.undo {
  width: 32px;
  min-width: 32px;
  height: 32px;
  min-height: 32px;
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
  min-height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  padding-left: 7px;
  border-radius: var(--r3);
  font-size: var(--text-sm);
}
.replay > span {
  min-width: 0;
  white-space: nowrap;
}
.replay small {
  display: block;
  overflow: hidden;
  color: var(--warn);
  font-size: var(--text-xs);
  line-height: 1.2;
  text-overflow: ellipsis;
}
.replay.lit {
  animation: look-lit 2.2s var(--ease-out);
}
.replay :deep(.ui-tabs__trigger) {
  min-width: 34px;
  min-height: 28px;
  padding: 0 10px;
  font-size: var(--text-sm);
}
@media (max-width: 1100px) {
  .replay :deep(.ui-tabs__trigger) {
    padding: 0 8px;
  }
}
[inert] {
  opacity: 0.4;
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
/* Into the details and back: the old content leaves quickly, the new rows follow each other. */
.deeper-leave-active,
.back-leave-active {
  transition:
    opacity 90ms var(--ease-in),
    transform 90ms var(--ease-in);
}
.deeper-leave-to {
  opacity: 0;
  transform: translateX(-14px);
}
.back-leave-to {
  opacity: 0;
  transform: translateX(14px);
}
:is(.deeper-enter-active, .back-enter-active) > :deep(*) {
  --from: 18px;
  animation: row-in var(--t-slow) var(--ease-out) backwards;
}
.back-enter-active > :deep(*) {
  --from: -18px;
}
:is(.deeper-enter-active, .back-enter-active) > :deep(:nth-child(2)) {
  animation-delay: 35ms;
}
:is(.deeper-enter-active, .back-enter-active) > :deep(:nth-child(3)) {
  animation-delay: 70ms;
}
:is(.deeper-enter-active, .back-enter-active) > :deep(:nth-child(n + 4)) {
  animation-delay: 105ms;
}
@keyframes row-in {
  from {
    opacity: 0;
    transform: translateX(var(--from));
  }
}
@media (prefers-reduced-motion: reduce) {
  :is(.deeper-enter-active, .back-enter-active) > :deep(*) {
    animation: none;
  }
}
.compact header {
  height: 48px;
}
.compact :is(button.title, .more, .apply) {
  height: 44px;
}
.compact .undo {
  width: 44px;
  height: 44px;
}
.compact .replay {
  min-height: 48px;
}
.compact .replay :deep(.ui-tabs__trigger) {
  min-height: 40px;
}
@keyframes look-lit {
  0%,
  40% {
    background: color-mix(in srgb, var(--next) 34%, transparent);
  }
}
</style>
