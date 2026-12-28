<script setup lang="ts">
import { directorOptions, type DirectorOption } from '~/utils/directorPlayback'
import type DirectorNext from '~/components/director/DirectorNext.vue'
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import { liveCaptureId } from '~/utils/stagePresentation'
import { distributionScene, connectionsScene, attackersScene } from '~/utils/stageDistribution'
import { useEventListener, useMediaQuery } from '@vueuse/core'
import { readState } from '~/lib/readState'
import { openStageWindow, raiseStageWindow } from '~/lib/stageWindow'
import { directorBoards, directorReturnPath, sceneLabel } from '~/utils/directorScenes'
import { namedPoints, stageLeaders, stageMoments, stageSheets } from '~/utils/stageHighlights'
import { playableRallies } from '~/utils/stagePresentation'

definePageMeta({ layout: false })

const route = useRoute()
const matchId = String(route.params.matchId)
const state = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { refreshIntervalMs: 15_000, profile: 'summary' })
useCoachSocket()
/** Known data can be here before the page from the server is taken over, which must look the same. */
const ready = ref(!useNuxtApp().isHydrating)
onMounted(() => (ready.value = true))
const match = computed(() => (ready.value ? (state.data.value?.match ?? null) : null))
const desk = useDirectorDesk(matchId, () => match.value)
const { link } = desk
const status = useDirectorStatus(desk, match)
const title = useMatchTitle(match)
useHead({ title: () => `導播台 · ${match.value ? title.value.label : 'VollyAI'}` })
const back = computed(() => directorReturnPath(matchId, route.query.from))

const sheets = computed(() => (match.value ? stageSheets(match.value) : []))
const setNumber = computed(() => desk.setNumber.value ?? sheets.value.at(-1)?.setNumber ?? 1)
const sheet = computed(() => sheets.value.find(item => item.setNumber === setNumber.value) ?? null)
const playable = computed(() => (match.value ? playableRallies(match.value) : []))
const moments = computed(() =>
  match.value && analytics.data.value ? stageMoments(match.value, analytics.data.value) : [],
)
const leaders = computed(() =>
  match.value && analytics.data.value
    ? stageLeaders(match.value, analytics.data.value, moments.value)
    : null,
)
const scouting = useScouting(
  () => match.value,
  () => analytics.data.value,
)
useEventListener('focus', () => {
  if (match.value && !scouting.loading.value) void scouting.refresh()
})
// Keep the already rehearsed scene frozen. New notes only change the next board selection.
const analysisBoards = computed(() =>
  match.value && !scouting.loading.value && !scouting.error.value
    ? {
        distribution: distributionScene(match.value, analytics.data.value, scouting.rows.value),
        connections: connectionsScene(match.value, analytics.data.value, scouting.rows.value),
        attackers: attackersScene(match.value, analytics.data.value, scouting.rows.value),
      }
    : null,
)
const boards = computed(() =>
  match.value
    ? directorBoards(
        match.value,
        analytics.data.value,
        sheet.value,
        setNumber.value,
        leaders.value,
        namedPoints(moments.value),
        analysisBoards.value?.distribution,
        analysisBoards.value?.connections,
        analysisBoards.value?.attackers,
      )
    : [],
)
const nextLabel = computed(() =>
  match.value ? sceneLabel(desk.next.value, match.value, analytics.data.value) : '',
)

const live = computed(() => match.value !== null && liveCaptureId(match.value) !== null)
const airLabel = computed(() => {
  const scene = desk.air.value
  if (!match.value || !scene) return ''
  const { transport } = desk
  // A match that is played back is at one of its rallies.
  return scene.kind === 'live' && transport.value?.kind === 'match' && transport.value.rallyId
    ? sceneLabel({ kind: 'rally', rallyId: transport.value.rallyId }, match.value, null)
    : sceneLabel(scene, match.value, analytics.data.value)
})
useShirtColors(match)

/** The big screen answers within a moment; until then the desk does not say that it is closed. */
const asked = ref(false)
onMounted(() => {
  const timer = setTimeout(() => (asked.value = true), 1_200)
  onUnmounted(() => clearTimeout(timer))
})

const notice = ref<string | null>(null)
watch(link.remote.status, (status, before) => {
  if (status === 'error' && before === 'paired')
    notice.value = '遙控已中斷。現在只會在本機預演，請重新連接螢幕。'
  if (status === 'paired') notice.value = null
})
/** Without a login the desk keeps working with what it has, but no new rally arrives. */
const sessionEnded = computed(() => readState.value === 'ended')
async function openStage() {
  notice.value = (await openStageWindow(`/stage/${matchId}`))
    ? null
    : '瀏覽器擋下了新視窗。請允許這個網站開啟彈出式視窗，再按一次。'
}
function raiseStage() {
  notice.value = raiseStageWindow() ? null : '叫不到大螢幕視窗，請從視窗列表切過去。'
}
/** A tablet cannot show the big screen on a second display. */
const canOpen = useMediaQuery('(any-pointer: fine)', { ssrWidth: 1280 })

const compact = useMediaQuery(
  '(max-width: 740px), (max-width: 1000px) and (max-height: 560px), (orientation: portrait) and (max-width: 1100px)',
  { ssrWidth: 1280 },
)
// A single preview stays in place as the director selects and takes a shot.
const monitor = ref<'air' | 'next'>('air')
const option = ref<DirectorOption>(null)
const preview = useTemplateRef<InstanceType<typeof DirectorNext>>('preview')
const dock = useTemplateRef<HTMLElement>('dock')
watch(
  option,
  () => {
    if (dock.value) dock.value.scrollTop = 0
  },
  { flush: 'post' },
)
watch(monitor, () => {
  if (compact.value) option.value = null
})
const picking = ref(false)
const selected = ref(false)
const libraryOpen = computed(() => compact.value && picking.value)
function previewChoice() {
  selected.value = true
  picking.value = false
  monitor.value = 'next'
}
// A tap in the phone library only previews a scene, even when it was already selected.
const libraryDesk: DirectorDesk = {
  ...desk,
  pick(scene) {
    if (!compact.value) return desk.pick(scene)
    desk.choose(scene)
    previewChoice()
  },
}
watch(compact, () => (picking.value = false))
onMounted(() => {
  selected.value = desk.next.value.kind !== 'card'
})
watch(desk.next, () => {
  // Restoring the last choice on mount should leave the opening picture visible.
  if (!desk.pickedAt.value) return
  selected.value = true
  if (compact.value && !desk.autoQueued.value) previewChoice()
})
watch(desk.taken, scene => {
  if (scene && compact.value) monitor.value = 'air'
})
watch(link.remote.status, status => {
  if (status === 'paired' && monitor.value) monitor.value = 'air'
})
function take() {
  // Without a big screen the monitor on the right plays it, with every move.
  if (compact.value && (!selected.value || picking.value)) return
  if (link.connected.value || asked.value) {
    desk.take()
    if (compact.value) monitor.value = 'air'
  }
}
const layers = useAiLayers()
const panelOpen = ref(false)
const helpOpen = ref(false)
function stepRally(step: -1 | 1) {
  const list = playable.value
  const scene = desk.next.value
  const at = scene.kind === 'rally' ? list.findIndex(rally => rally.id === scene.rallyId) : -1
  const inSet = list.filter(rally => rally.display_set_number === setNumber.value)
  const target = at < 0 ? inSet.at(step > 0 ? 0 : -1) : list[at + step]
  if (target) {
    desk.setNumber.value = target.display_set_number
    desk.choose({ kind: 'rally', rallyId: target.id })
  }
  return true
}
function chooseLatest() {
  const latest = playable.value.at(-1)
  if (!latest) return
  desk.setNumber.value = latest.display_set_number
  desk.choose({ kind: 'rally', rallyId: latest.id })
  if (compact.value) previewChoice()
}
useDirectorKeys({
  take,
  live: () => (link.connected.value || asked.value) && desk.take({ kind: 'live' }),
  board: index => {
    const board = boards.value[index]
    if (board && !board.empty) desk.choose(board.scene)
  },
  layer: key => layers.toggle(key),
  set: step => {
    const list = sheets.value.map(item => item.setNumber)
    const target = list[list.indexOf(setNumber.value) + step]
    if (target !== undefined) desk.setNumber.value = target
  },
  rally: stepRally,
  latest: chooseLatest,
  toggle: () => desk.control({ action: 'toggle' }),
  restart: () => desk.control({ action: 'restart' }),
  help: () => (helpOpen.value = !helpOpen.value),
  close: () => {
    const open = panelOpen.value || helpOpen.value || picking.value || !!option.value
    option.value = null
    picking.value = false
    panelOpen.value = helpOpen.value = false
    return open
  },
})
</script>

<template>
  <main
    class="director surface-dark"
    :class="{ compact }"
    :style="kitStyle(kitsOf(matchId, link.cue.value.colors))"
  >
    <DirectorBar
      v-model:help="helpOpen"
      :picking="libraryOpen"
      @back-to-preview="picking = false"
      @status="panelOpen = true"
      :match-id="matchId"
      :title="match ? title.label : '導播台'"
      :back="back"
      :desk="desk"
      :can-open="canOpen && !compact"
      :compact="compact"
      @open="openStage"
      @raise="raiseStage"
    />
    <p v-if="notice" class="director__notice" role="alert">
      {{ notice }}<UiButton variant="ghost" @click="notice = null">知道了</UiButton>
    </p>

    <p v-if="sessionEnded && match" class="director__notice" role="alert">
      登入已過期，不會再有新的回合。大螢幕會繼續播出。
      <UiButton
        variant="secondary"
        :to="{ path: '/login', query: { auth: 'required', redirect: route.fullPath } }"
        >重新登入</UiButton
      >
    </p>

    <template v-if="match">
      <div class="director__work">
        <!-- Keep the library mounted so its selection and scroll position survive a settings edit. -->
        <DirectorLibrary
          v-show="!compact || libraryOpen"
          :inert="!compact && !!option"
          :compact="compact"
          :desk="libraryDesk"
          :match="match"
          :analytics="analytics.data.value"
          :failed="Boolean(analytics.error.value)"
          :sheets="sheets"
          :playable="playable"
          :moments="moments"
          @latest="chooseLatest"
          @retry="analytics.refresh()"
        >
          <DirectorBoards
            v-if="compact"
            compact
            :desk="libraryDesk"
            :match="match"
            :analytics="analytics.data.value"
            :boards="boards"
          />
        </DirectorLibrary>
        <div
          class="director__screens"
          :inert="libraryOpen"
          :class="{ obscured: libraryOpen, configuring: !!option }"
        >
          <DirectorNext
            ref="preview"
            v-model:option="option"
            :compact="compact"
            :expanded="monitor === 'next'"
            :selected="selected"
            @browse="picking = true"
            :match="match"
            :analytics="analytics.data.value"
            :desk="desk"
            :status="status"
            :asked="asked"
            :title="nextLabel"
            :playable="playable"
            :sheets="sheets"
            :live="live"
            @take="take"
          />
          <DirectorAir
            v-model:option="option"
            :monitor="monitor"
            :next-title="selected ? nextLabel : ''"
            @browse="picking = true"
            @preview="monitor = $event"
            :match="match"
            :analytics="analytics.data.value"
            :desk="desk"
            :status="status"
            :asked="asked"
            :can-open="canOpen && !compact"
            :compact="compact"
            :title="airLabel"
            :live="live"
            @open="openStage"
          />
          <Transition name="sheet">
            <section id="director-options" v-show="option" aria-label="導播設定" data-own-enter>
              <div class="options-bar">
                <strong v-if="!compact">導播設定</strong>
                <button
                  v-for="item in directorOptions"
                  :key="item.value"
                  type="button"
                  :aria-pressed="item.value === option"
                  @click="option = item.value"
                >
                  {{ item.label }}
                </button>
                <button class="close-options" type="button" @click="option = null">收起</button>
              </div>
              <div ref="dock" class="options-body">
                <DirectorPlaybackModes v-if="option === 'playback'" :note="preview?.second?.note" />
                <div id="director-layers"></div>
                <MotionControls
                  v-if="option === 'motion'"
                  scope="stage"
                  @activate="layers.on.value = true"
                />
              </div>
            </section>
          </Transition>
          <DirectorBoards
            v-if="!compact"
            class="director__boards"
            :desk="desk"
            :match="match"
            :analytics="analytics.data.value"
            :boards="boards"
          />
        </div>
        <Transition name="panel">
          <DirectorPanel
            v-if="panelOpen"
            :desk="desk"
            :status="status"
            @close="panelOpen = false"
          />
        </Transition>
      </div>
      <DirectorStatusBar v-if="!compact" v-model:open="panelOpen" :status="status" />
    </template>
    <UiState
      v-else-if="state.error.value"
      kind="error"
      title="讀不到這場比賽"
      line="確認已登入、網路正常，再試一次。"
      :error="state.error.value"
      :retrying="state.pending.value"
      @retry="state.refresh()"
    />
    <UiSkeleton v-else class="director__wait" shape="panel" label="載入比賽中" />
  </main>
</template>

<style scoped>
/*
 * Read from left to right: find it, look at it, put it on air, control it. Only the list scrolls;
 * the size of the two pictures follows from the window, so every button is always in reach.
 */
.director {
  --side: max(var(--s4), env(safe-area-inset-left), env(safe-area-inset-right));
  --list: clamp(280px, 25vw, 360px);
  /* What stands above and below the picture on air, the row of other pictures included. */
  --around: 396px;
  --air: min(
    calc((100vw - var(--list) - var(--s4) * 4) * 0.66),
    calc((100dvh - var(--around)) * 16 / 9)
  );
  height: 100dvh;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-top: env(safe-area-inset-top);
  background: var(--bg);
  line-height: var(--leading);
  user-select: none;
}
.director__notice {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  margin: 0 var(--side) var(--s2);
  padding: 0 var(--s1) 0 var(--s4);
  border-left: 3px solid var(--warn);
  background: var(--surface-2);
  font-size: var(--text-md);
}
.director__work {
  position: relative;
  min-height: 0;
  display: grid;
  flex: 1;
  grid-template-columns: var(--list) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  border-top: 1px solid var(--line);
}
.director__screens {
  grid-column: 2;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--air);
  grid-template-rows: auto minmax(0, 1fr);
  gap: 0 var(--s5);
  overflow: hidden;
  padding: 0 var(--s4) var(--s2);
}
/* The work grid owns the sidebar. Keep the two monitor columns at their original size. */
.director:not(.compact) #director-options {
  position: absolute;
  inset: 0 auto 0 0;
  box-sizing: border-box;
  width: var(--list);
  border-right: 1px solid var(--line);
  padding: var(--s2) var(--s3) 0;
  z-index: 2;
  background: var(--bg);
}
/* The list stays where it is; the settings slide over it and back. */
.sheet-enter-active,
.sheet-leave-active {
  transition:
    transform var(--t-slow) var(--ease-out),
    opacity var(--t-base) var(--ease-out);
}
.sheet-leave-active {
  transition-duration: var(--t-base), var(--t-fast);
  transition-timing-function: var(--ease-in);
}
.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
  transform: translateX(-28px);
}
.compact .sheet-enter-from,
.compact .sheet-leave-to {
  transform: translateY(20px);
}
.options-body > :deep(*) {
  animation: option-in var(--t-base) var(--ease-out);
}
@keyframes option-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
#director-options {
  min-height: 0;
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}
.options-bar {
  flex: none;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: center;
  gap: 6px 4px;
  padding-bottom: var(--s2);
  border-bottom: 1px solid var(--line);
  font-size: var(--text-sm);
}
.options-bar strong {
  grid-column: span 2;
  font-size: var(--text-md);
}
.options-bar button {
  border: 0;
  border-radius: 7px;
  color: var(--text-2);
  padding: 0 2px;
  font: inherit;
  white-space: nowrap;
  min-height: 36px;
  background: none;
  cursor: pointer;
}
.options-bar button[aria-pressed='true'] {
  color: var(--text);
  background: var(--surface-2);
  font-weight: var(--weight-strong);
}
.options-bar .close-options {
  justify-self: end;
  color: var(--text);
  border: 1px solid var(--line);
  padding-inline: 10px;
}
.director:not(.compact) .close-options {
  grid-area: 1 / 3;
}
.options-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding-block: var(--s2) var(--s4);
}
.compact #director-options {
  flex: 1 0 168px;
  order: 1;
  border-top: 1px solid var(--line);
  padding-top: 6px;
}
.compact .options-bar {
  grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
  font-size: 13px;
}
.compact .director__screens.configuring {
  gap: 8px;
}
.compact .configuring :deep(.air__line),
.compact .configuring :deep(.air__bar),
.compact .configuring :deep(.preview-controls) {
  display: none;
}

.compact .options-bar button {
  min-height: 44px;
}
@media (max-height: 700px) {
  .compact .configuring > .next {
    display: none;
  }
}
.director__boards {
  grid-column: 1 / -1;
  align-self: end;
}
.director__wait {
  flex: 1;
  margin: var(--gap);
}
.panel-enter-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.panel-leave-active {
  transition: opacity var(--t-fast) var(--ease-in);
}
.panel-enter-from {
  opacity: 0;
  transform: translateY(12px);
}
.panel-leave-to {
  opacity: 0;
}
@media (max-height: 759px) {
  .director {
    --around: 312px;
  }
}
.compact {
  --side: max(16px, env(safe-area-inset-left), env(safe-area-inset-right));
  padding-bottom: env(safe-area-inset-bottom);
}
.compact .director__work {
  display: flex;
  flex-direction: column;
}
.compact .director__screens {
  --monitor-width: 100%;
  --transport-gap: clamp(0px, 16dvh - 92px, 52px);
  display: flex;
  flex: 1;
  width: 100%;
  max-width: 800px;
  margin-inline: auto;
  flex-direction: column;
  gap: 20px;
  padding: 16px var(--side) max(16px, 3dvh);
  overflow: auto;
  overscroll-behavior: contain;
}
.compact .director__screens.obscured {
  position: absolute;
  inset: 0;
  visibility: hidden;
}
.compact .director__screens > .air {
  order: -1;
  flex: none;
}
.compact .director__screens > .next {
  margin-top: auto;
  flex: none;
}
.compact .director__work > .library {
  flex: 1;
  min-width: 0;
  border-right: 0;
}
.compact .director__work > .panel {
  grid-template-columns: minmax(0, 1fr);
  padding-bottom: 20px;
}
@media (max-height: 650px) {
  .compact .director__screens {
    gap: 10px;
    padding-block: 10px;
  }
}
@media (orientation: landscape) and (max-height: 560px) and (min-width: 568px) {
  .compact .director__screens {
    --monitor-width: min(100%, (100dvh - 94px) * 16 / 9);
    max-width: none;
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(276px, 38vw, 364px);
    grid-template-rows: auto auto 1fr auto;
    gap: 8px 18px;
    align-items: center;
  }
  .compact .director__screens > .air {
    display: contents;
  }
  .compact .director__screens.configuring {
    grid-template-rows: minmax(0, 1fr);
    align-items: center;
  }
  .compact .configuring :deep(.monitor-tabs),
  .compact .configuring > .next {
    display: none;
  }
  .compact .configuring :deep(.air__picture),
  .compact .configuring :deep(#director-next-slot) {
    grid-row: 1;
  }
  .compact #director-options {
    grid-row: 1;
    grid-column: 2;
    align-self: stretch;
    padding: 0;
    border: 0;
  }
  .compact .options-bar button {
    font-size: 13px;
    padding: 0 5px;
  }

  .compact .director__screens > .next {
    grid-column: 2;
    grid-row: 4;
  }
}
</style>
