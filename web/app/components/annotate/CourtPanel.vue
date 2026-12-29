<script setup lang="ts">
import { useRafFn } from '@vueuse/core'
import { Check, LoaderCircle, Undo2, X } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import type { CourtEditor, CourtMoment } from '~/composables/annotate/useCourtEditor'
import { drawCourtClose } from '~/utils/annotate/courtClose'
import { COURT_PLANS } from '~/utils/court/courtFit'

/** Beside the picture: which point is meant, on a plan that lies as the court does, and a check. */
const props = defineProps<{
  editor: CourtEditor
  video: HTMLVideoElement | null
  /** The rally on screen, for a camera that was moved during the match. */
  rally: { name: string; from: CourtMoment } | null
}>()
const { editor } = props
const { saved, draft, points, target, handles, selected, matrix, plan, placed, problem } = editor
const { searching, notFound, busy, changed, mode, partly } = editor

const court = computed(() => COURT_PLANS[draft.value.layout])
const upright = computed(() => draft.value.layout === 'end')
const pins = computed(() => draft.value.pins)
/** Three-metre lines and the middle, as they lie on the plan. */
const marks = computed(() => [6, 9, 12])
const locking = computed(
  () => mode.value === 'locked' || changed.value || searching.value || notFound.value,
)
const wholeMatch = ref(true)
watch(
  () => [changed.value, props.rally?.name],
  () => (wholeMatch.value = true),
)
const canPart = computed(() => Boolean(saved.value?.locks.length && props.rally && changed.value))
const from = computed(() => (canPart.value && !wholeMatch.value ? props.rally!.from : null))
const lock = () => editor.lock(from.value)
const effect = computed(() => editor.effect(from.value))

/* A close look at every point, all at once: a line that lies beside the painted one shows. */
const checks = computed(() => (plan.value ? handles.value.filter(item => item.visible) : []))
const views = new Map<string, HTMLCanvasElement>()
const keep = (key: string, element: unknown) =>
  element ? views.set(key, element as HTMLCanvasElement) : views.delete(key)
useRafFn(
  () => {
    if (!props.video) return
    for (const item of checks.value) {
      const canvas = views.get(item.key)
      if (canvas)
        drawCourtClose(canvas, props.video, { at: item.place, width: 0.075, matrix: matrix.value })
    }
  },
  { fpsLimit: 12 },
)
</script>

<template>
  <aside class="court-panel" aria-label="球場線">
    <header>
      <h2>球場線</h2>
      <UiIconButton label="關閉球場線" @click="editor.close"><X :size="18" /></UiIconButton>
    </header>
    <div class="modes" role="group" aria-label="模式">
      <button
        type="button"
        :aria-pressed="!locking"
        :disabled="busy"
        @click="locking && editor.automatic()"
      >
        自動偵測
      </button>
      <button type="button" :aria-pressed="locking" :disabled="busy" @click="editor.lockMode">
        鎖定
      </button>
    </div>

    <UiScrollArea class="body">
      <p v-if="!locking" class="word">AI 看每個畫面決定球場在哪。</p>
      <template v-else>
        <div v-if="searching" class="step">
          <b><LoaderCircle :size="18" class="turning" />模型找線中</b>
          <UiButton variant="secondary" @click="editor.restart">自己點</UiButton>
        </div>
        <div v-else-if="target" class="step" role="status">
          <small>{{ notFound && !placed ? '模型沒找到，自己點' : `${placed + 1}／4` }}</small>
          <b>點「{{ target.name }}」</b>
          <UiButton variant="secondary" @click="editor.skip">畫面上看不到</UiButton>
        </div>
        <div v-else-if="problem" class="step bad" role="alert">
          <b>{{ problem }}</b>
          <UiButton variant="secondary" @click="editor.restart">重新點</UiButton>
        </div>

        <svg
          class="plan"
          :class="{ upright }"
          :viewBox="`-1.6 -1.6 ${court.width + 3.2} ${court.height + 3.2}`"
          role="group"
          aria-label="球場上的點"
        >
          <rect :width="court.width" :height="court.height" />
          <line
            v-for="at in marks"
            :key="at"
            :class="{ net: at === 9 }"
            :x1="upright ? 0 : at"
            :x2="upright ? 9 : at"
            :y1="upright ? at : 0"
            :y2="upright ? at : 9"
          />
          <g
            v-for="item in points"
            :key="item.key"
            class="dot"
            :class="{
              pinned: pins[item.key],
              next: target?.key === item.key,
              chosen: selected === item.key,
            }"
            role="button"
            tabindex="0"
            :aria-label="item.name"
            @click="editor.pick(item.key)"
            @keydown.enter.prevent="editor.pick(item.key)"
          >
            <title>{{ item.name }}</title>
            <circle class="hit" :cx="item.at.x" :cy="item.at.y" r="1.5" />
            <circle class="halo" :cx="item.at.x" :cy="item.at.y" r="1.1" />
            <circle :cx="item.at.x" :cy="item.at.y" r="0.55" />
          </g>
        </svg>

        <div class="acts">
          <UiButton variant="secondary" :disabled="searching" @click="editor.find"
            >讓模型找</UiButton
          >
          <UiButton variant="secondary" @click="editor.restart">從頭點</UiButton>
          <UiButton v-if="plan" variant="secondary" @click="editor.turn">轉 90°</UiButton>
          <UiIconButton label="復原" :disabled="!editor.canUndo.value" @click="editor.undo"
            ><Undo2 :size="17"
          /></UiIconButton>
        </div>

        <ul v-if="checks.length" class="checks" aria-label="每個點的近看">
          <li v-for="item in checks" :key="item.key">
            <button
              type="button"
              :aria-pressed="selected === item.key"
              @click="editor.select(selected === item.key ? null : item.key)"
            >
              <canvas :ref="element => keep(item.key, element)" />
              <span>{{ item.name }}</span>
            </button>
          </li>
        </ul>
      </template>
    </UiScrollArea>

    <footer>
      <div v-if="canPart" class="modes" role="group" aria-label="從哪裡開始用">
        <button type="button" :aria-pressed="wholeMatch" @click="wholeMatch = true">整場</button>
        <button type="button" :aria-pressed="!wholeMatch" @click="wholeMatch = false">
          從{{ rally!.name }}起
        </button>
      </div>
      <p v-if="locking && changed && matrix && effect.rallies" class="effect">
        重新分析 {{ effect.rallies }} 球，約 {{ effect.minutes }} 分鐘
      </p>
      <UiButton
        v-if="locking && (changed || mode !== 'locked')"
        block
        :disabled="!matrix || Boolean(problem) || searching"
        :loading="busy"
        @click="lock"
        >{{ from ? `從${rally!.name}起套用` : '套用到整場' }}</UiButton
      >
      <div v-else-if="mode === 'locked'" class="done">
        <Check :size="17" />{{ partly ? '已鎖定，前後不同' : '整場已鎖定' }}
        <UiButton v-if="partly" variant="secondary" :loading="busy" @click="editor.everywhere"
          >整場都用這個</UiButton
        >
      </div>
      <div v-if="!changed && saved && (saved.outdated || saved.working)" class="old">
        <span>{{
          saved.working ? `${saved.working} 球分析中` : `${saved.outdated} 球用的是舊的球場線`
        }}</span>
        <UiButton
          v-if="saved.outdated && !saved.working"
          variant="secondary"
          :loading="busy"
          @click="editor.rerun"
          >重新分析</UiButton
        >
      </div>
    </footer>
  </aside>
</template>

<style scoped>
.court-panel {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  border-left: 1px solid var(--line);
  background: #121519;
  color: #edf1f4;
  font-size: 14px;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px 6px 14px;
}
h2 {
  margin: 0;
  font-size: 17px;
}
.modes {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  margin: 0 12px 10px;
  border-radius: 7px;
  background: #1d2127;
}
.court-panel .modes button {
  min-height: 38px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #a3acb6;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}
.court-panel .modes button:hover {
  color: #fff;
}
.court-panel .modes button[aria-pressed='true'] {
  background: #edf1f4;
  color: #0b0d10;
}
.court-panel button:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}
.body {
  min-height: 0;
}
.word {
  margin: 8px 14px;
  color: #a3acb6;
}
.step {
  display: grid;
  gap: 6px;
  margin: 2px 12px 8px;
  padding: 12px;
  border-radius: 8px;
  background: #ffb93d1c;
}
.step small {
  color: #ffb93d;
  font-size: 13px;
}
.step b {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
}
.step.bad {
  background: #ff6b571f;
}
.turning {
  animation: court-turn 0.8s linear infinite;
}
@keyframes court-turn {
  to {
    transform: rotate(1turn);
  }
}
.plan {
  display: block;
  width: calc(100% - 24px);
  max-height: 210px;
  margin: 0 12px;
}
.plan rect {
  fill: #20262d;
  stroke: #cfd6dd;
  stroke-width: 0.14;
}
.plan line {
  stroke: #8a949f;
  stroke-width: 0.12;
}
.plan .net {
  stroke: #edf1f4;
  stroke-width: 0.26;
}
.dot {
  cursor: pointer;
  outline: 0;
}
.dot circle {
  fill: #5c6671;
}
.dot .hit {
  fill: transparent;
}
.dot .halo {
  fill: transparent;
}
.dot.pinned circle:last-child {
  fill: #fff;
}
.dot:hover circle:last-child,
.dot:focus-visible circle:last-child,
.dot.next circle:last-child,
.dot.chosen circle:last-child {
  fill: #ffb93d;
}
.dot.chosen .halo {
  fill: #ffb93d40;
}
.dot.next .halo {
  fill: #ffb93d;
  animation: court-next 1.2s var(--ease-out) infinite;
  transform-box: fill-box;
  transform-origin: center;
}
@keyframes court-next {
  from {
    opacity: 0.7;
    transform: scale(0.5);
  }
  to {
    opacity: 0;
    transform: scale(1.5);
  }
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 8px 12px;
}
.checks {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
  margin: 4px 12px 12px;
  padding: 0;
  list-style: none;
}
.court-panel .checks button {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: #a3acb6;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.checks canvas {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 6px;
  background: #000;
  outline: 2px solid transparent;
  outline-offset: -2px;
}
.checks button:hover canvas {
  outline-color: #ffb93d80;
}
.checks button[aria-pressed='true'] canvas {
  outline-color: #ffb93d;
}
.checks span {
  display: block;
  padding: 3px 2px 0;
}
footer {
  padding: 10px 12px 12px;
  border-top: 1px solid #242a30;
}
footer .modes {
  margin: 0 0 10px;
}
footer:empty {
  display: none;
}
.effect {
  margin: 0 0 8px;
  color: #a3acb6;
}
.done :deep(button) {
  margin-left: auto;
}
.done {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-weight: 600;
}
.old {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  color: #a3acb6;
}
@media (prefers-reduced-motion: reduce) {
  .turning,
  .dot.next .halo {
    animation: none;
    opacity: 0.6;
  }
}
</style>
