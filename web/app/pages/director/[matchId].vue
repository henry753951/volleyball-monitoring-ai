<script setup lang="ts">
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import { OWN, scenarioNames, toggleLook } from '~/utils/director/scenarios'
import { scenarioNamesOnly, SHELF_MIN, shelfLimit, shelfUsual } from '~/utils/director/deskLayout'
import { liveCaptureId } from '~/utils/stage/stagePresentation'
import {
  distributionScene,
  connectionsScene,
  attackersScene,
} from '~/utils/stage/stageDistribution'
import { useEventListener, useLocalStorage, useMediaQuery, useWindowSize } from '@vueuse/core'
import { readState } from '~/lib/app/readState'
import { openStageWindow, raiseStageWindow } from '~/lib/stage/stageWindow'
import { directorBoards, directorReturnPath, sceneLabel } from '~/utils/director/directorScenes'
import {
  unnamedPoints,
  stageLeaders,
  stageMoments,
  stageSheets,
} from '~/utils/stage/stageHighlights'
import { playableRallies } from '~/utils/stage/stagePresentation'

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
        unnamedPoints(moments.value),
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
  if (status === 'error' && before === 'away')
    notice.value = '遙控已結束。現在只會在這裡預演，要控制大螢幕請再連一次。'
  if (status === 'paired') notice.value = null
})
/** The camera of a phone opened the address on the big screen: nothing has to be typed. */
onMounted(() => {
  const { pair, ...query } = useRoute().query
  if (typeof pair !== 'string') return
  link.remote.join(pair)
  void useRouter().replace({ query })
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
/** Held upright there is room below the picture: what can be put on air lies there all the time. */
const upright = useMediaQuery('(orientation: portrait) and (max-width: 1100px)', {
  ssrWidth: 1280,
})
const stacked = computed(() => compact.value && upright.value)
// A single preview stays in place as the director selects and takes a shot.
const monitor = ref<'air' | 'next'>('air')
/** On a phone the settings of the look take the place under the picture. */
const settings = ref(false)
const advanced = ref(false)
/* The height of the pictures below; the monitors take the rest. It is kept on this computer. */
const { width: windowWidth, height: windowHeight } = useWindowSize({
  initialWidth: 1440,
  initialHeight: 900,
})
const usualShelf = computed(() => shelfUsual(windowWidth.value, windowHeight.value))
const shelfMax = computed(() => shelfLimit(windowWidth.value, windowHeight.value))
const shelfOwn = useLocalStorage<number | null>('volley-desk-shelf', null, {
  initOnMounted: true,
  serializer: { read: value => Number(value) || null, write: value => String(value ?? '') },
})
const shelf = computed({
  get: () => Math.max(SHELF_MIN, Math.min(shelfMax.value, shelfOwn.value ?? usualShelf.value)),
  set: value => (shelfOwn.value = value === usualShelf.value ? null : value),
})
const namesOnly = computed(() =>
  scenarioNamesOnly(windowWidth.value, windowHeight.value, shelf.value),
)
watch([compact, stacked], () => (settings.value = false))
watch(settings, open => {
  advanced.value = false
  // A change is seen in the preview first.
  if (open && selected.value) monitor.value = 'next'
})
const picking = ref(false)
const selected = ref(false)
const libraryOpen = computed(() => compact.value && !stacked.value && picking.value)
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
  if (compact.value && (!selected.value || libraryOpen.value)) return
  if (link.connected.value || asked.value) {
    desk.take()
    if (compact.value) monitor.value = 'air'
  }
}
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
  layer: key => {
    const { look, edit } = desk.look
    const { layers } = look.value
    edit(
      key === 'on'
        ? { ...look.value, layers: { ...layers, on: !layers.on } }
        : toggleLook(look.value, key, 'stage'),
    )
  },
  scenario: index => desk.look.pick(scenarioNames[index] ?? OWN),
  applyLook: desk.look.apply,
  undoLook: desk.look.undo,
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
    const open =
      panelOpen.value || helpOpen.value || picking.value || settings.value || advanced.value
    settings.value = advanced.value = false
    picking.value = false
    panelOpen.value = helpOpen.value = false
    return open
  },
})
/** The colours are read from the shirts, and somebody here may know better. */
const teamKits = computed(() => {
  const colors = kitsOf(matchId, desk.link.cue.value.colors)
  return (['home', 'away'] as const).flatMap((side, index) => {
    const team = match.value?.teams[index]
    return team ? [{ side, name: team.shortName || team.name, color: colors[side] }] : []
  })
})
</script>

<template>
  <main
    class="director surface-dark"
    :class="{ compact, stacked }"
    :style="[kitStyle(kitsOf(matchId, link.cue.value.colors)), { '--shelf': `${shelf}px` }]"
  >
    <DirectorBar
      v-if="compact || !match"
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
    >
      <DirectorAnalysis v-if="match && compact" :match="match" />
    </DirectorBar>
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
        <div class="director__side">
          <DirectorBar
            v-if="!compact"
            v-model:help="helpOpen"
            part="title"
            :match-id="matchId"
            :title="title.label"
            :back="back"
            :desk="desk"
            :can-open="canOpen"
          />
          <DirectorLibrary
            v-show="!compact || stacked || libraryOpen"
            :compact="compact"
            :stacked="stacked"
            @look="settings = $event"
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
            <template v-if="stacked" #look>
              <DirectorLook
                v-model:advanced="advanced"
                compact
                :desk="desk"
                :live="live"
                :kits="teamKits"
              />
            </template>
          </DirectorLibrary>
        </div>
        <div
          class="director__screens"
          :inert="libraryOpen"
          :class="{
            obscured: libraryOpen,
            configuring: compact && !stacked && settings,
            advanced: advanced && !stacked,
          }"
        >
          <DirectorNext
            v-model:settings="settings"
            :trying="advanced"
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
            :scouting="scouting.rows.value"
            @take="take"
          >
            <template v-if="!compact" #look="{ folded }">
              <DirectorLook
                v-model:advanced="advanced"
                :names-only="namesOnly"
                :desk="desk"
                :live="live"
                :folded="folded"
                :kits="teamKits"
              />
            </template>
          </DirectorNext>
          <DirectorAir
            v-model:settings="settings"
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
            <section v-if="compact && !stacked" v-show="settings" id="director-options">
              <DirectorLook
                v-model:advanced="advanced"
                compact
                :desk="desk"
                :live="live"
                :kits="teamKits"
              />
            </section>
          </Transition>
          <DirectorShelfHandle
            v-if="!compact"
            v-model="shelf"
            class="director__handle"
            :min="SHELF_MIN"
            :max="shelfMax"
            :usual="usualShelf"
          />
          <Transition name="shelf">
            <DirectorResults
              v-if="!compact && advanced"
              class="director__results"
              :state="desk.look"
              @close="advanced = false"
            />
          </Transition>
          <Transition name="shelf">
            <DirectorBoards
              v-if="!compact"
              v-show="!advanced"
              class="director__boards"
              :desk="desk"
              :match="match"
              :analytics="analytics.data.value"
              :boards="boards"
            />
          </Transition>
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
      <DirectorStatusBar v-if="!compact" v-model:open="panelOpen" :status="status">
        <DirectorBar
          v-model:help="helpOpen"
          part="tools"
          :match-id="matchId"
          :title="title.label"
          :back="back"
          :desk="desk"
          :can-open="canOpen"
          @open="openStage"
          @raise="raiseStage"
        >
          <DirectorAnalysis :match="match" />
        </DirectorBar>
      </DirectorStatusBar>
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
  /* The two bars, the title, the line of time and the handle; the pictures below have --shelf. */
  --fixed: 176px;
  --settings: 344px;
  --edges: calc(var(--s4) * 2 + var(--s5));
  --wanted: calc((100dvh - var(--fixed) - var(--shelf)) * 16 / 9);
  /* The list gives some of its width to the picture on air when that has the height for it. */
  --list: clamp(
    280px,
    calc(100vw - var(--wanted) - var(--settings) - var(--edges)),
    clamp(280px, 25vw, 360px)
  );
  --air: min(var(--wanted), calc(100vw - var(--list) - var(--settings) - var(--edges)));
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
}
/* The name of the match only takes the width of the list; both pictures reach the top. */
.director__side {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--line);
}
.director__side > .library {
  flex: 1;
  border-right: 0;
}
.compact .director__side {
  display: contents;
}
.compact .director__work {
  border-top: 1px solid var(--line);
}
.director__screens {
  grid-column: 2;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--air);
  /* The other pictures get all the height that the two monitors and their settings leave. */
  grid-template-rows: auto minmax(0, 1fr) auto var(--shelf);
  gap: 0 var(--s5);
  overflow: hidden;
  padding: 6px var(--s4) var(--s2);
}
/* Both places are fixed: whatever comes or goes on the shelf may not push them aside. */
.director__screens > .next {
  grid-area: 1 / 1 / 3 / 2;
}
.director__screens > .air {
  grid-area: 1 / 2;
}
/* The details need the height; the other pictures make room, the two monitors do not. */
.director__screens.advanced > .next {
  z-index: 1;
  grid-area: 1 / 1 / -1 / 2;
}
/* Both stand on the same shelf: one sinks while the other rises. */
.shelf-enter-active {
  transition:
    opacity 300ms var(--ease-out),
    transform 380ms var(--ease-out);
}
.shelf-leave-active {
  pointer-events: none;
  transition:
    opacity 160ms var(--ease-in),
    transform 200ms var(--ease-in);
}
.shelf-enter-from {
  opacity: 0;
  transform: translateY(36px);
}
.shelf-leave-to {
  opacity: 0;
  transform: translateY(28px);
}
.director__handle {
  grid-area: 3 / 1 / auto / -1;
}
.director__screens.advanced > .director__handle {
  grid-column: 2;
}
/* What the analysis knows takes the place of the other pictures while the look is worked on. */
.director__results {
  grid-area: 4 / 2;
  height: 100%;
}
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
  transform: translateY(24px);
}
@media (prefers-reduced-motion: reduce) {
  .shelf-enter-active,
  .shelf-leave-active,
  .sheet-enter-active,
  .sheet-leave-active {
    animation: none;
    transition: none;
  }
}
.compact #director-options {
  flex: 1 0 168px;
  order: 1;
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
  border-top: 1px solid var(--line);
  padding: 0 2px 6px;
}
.compact .director__screens.configuring {
  gap: 8px;
}
.compact .configuring :deep(.air__line),
.compact .configuring :deep(.air__bar),
.compact .configuring :deep(.preview-controls) {
  display: none;
}

@media (max-height: 700px) {
  .compact .configuring > .next {
    display: none;
  }
}
.director__boards {
  grid-area: 4 / 1 / auto / -1;
  padding-top: 2px;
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
.compact .library {
  flex: 1;
  min-width: 0;
  border-right: 0;
}
.compact .director__work > .panel {
  grid-template-columns: minmax(0, 1fr);
  padding-bottom: 20px;
}
/* Upright: the picture as wide as the screen, one line to control it, one to take the next one, and
   the lists fill all that is left. */
.stacked {
  --monitor-width: 100%;
  --transport-gap: 0px;
}
.stacked .director__work {
  border-top: 0;
}
.stacked .director__screens {
  flex: none;
  order: -1;
  max-width: none;
  gap: 0;
  padding: 0;
  overflow: visible;
}
.stacked .director__screens > .next {
  margin: 0;
}
.stacked .library {
  border-top: 1px solid var(--line);
}
.stacked :deep(.bar) {
  height: 48px;
  padding-right: var(--s1);
}
@media (max-height: 650px) {
  .compact:not(.stacked) .director__screens {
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
  .compact .director__screens > .next {
    grid-column: 2;
    grid-row: 4;
  }
}
</style>
