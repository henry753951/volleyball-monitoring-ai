<script setup lang="ts">
import { liveCaptureId } from '~/utils/stagePresentation'
import { useMediaQuery } from '@vueuse/core'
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
const desk = useDirectorDesk(matchId)
const { link } = desk
/** Known data can be here before the page from the server is taken over, which must look the same. */
const ready = ref(!useNuxtApp().isHydrating)
onMounted(() => (ready.value = true))
const match = computed(() => (ready.value ? (state.data.value?.match ?? null) : null))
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
const boards = computed(() =>
  match.value
    ? directorBoards(
        match.value,
        analytics.data.value,
        sheet.value,
        setNumber.value,
        leaders.value,
        namedPoints(moments.value),
      )
    : [],
)
const nextLabel = computed(() =>
  match.value ? sceneLabel(desk.next.value, match.value, analytics.data.value) : '',
)

/** The big screen answers within a moment; until then the desk does not say that it is closed. */
const asked = ref(false)
onMounted(() => {
  const timer = setTimeout(() => (asked.value = true), 1_200)
  onUnmounted(() => clearTimeout(timer))
})

const notice = ref<string | null>(null)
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

function take() {
  // Without a big screen the monitor on the right plays it, with every move.
  if (link.connected.value || asked.value) desk.take()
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
}
useDirectorKeys({
  take,
  live: () => (link.connected.value || asked.value) && desk.take({ kind: 'live' }),
  board: index => {
    const board = boards.value[index]
    if (board && !board.empty) desk.choose(board.scene)
  },
  layer: key => (layers[key].value = !layers[key].value),
  set: step => {
    const list = sheets.value.map(item => item.setNumber)
    const target = list[list.indexOf(setNumber.value) + step]
    if (target !== undefined) desk.setNumber.value = target
  },
  rally: stepRally,
  latest: chooseLatest,
  help: () => (helpOpen.value = !helpOpen.value),
  close: () => {
    const open = panelOpen.value || helpOpen.value
    panelOpen.value = helpOpen.value = false
    return open
  },
})
</script>

<template>
  <main
    class="director surface-dark"
    :style="{ '--home': link.cue.value.colors.home, '--away': link.cue.value.colors.away }"
  >
    <DirectorBar
      v-model:help="helpOpen"
      :match-id="matchId"
      :title="match ? title.label : '導播台'"
      :back="back"
      :desk="desk"
      :asked="asked"
      :can-open="canOpen"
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
      <DirectorMonitors
        :match="match"
        :analytics="analytics.data.value"
        :desk="desk"
        :status="status"
        :asked="asked"
      >
        <DirectorControls
          :desk="desk"
          :status="status"
          :next-label="nextLabel"
          :asked="asked"
          :live="match ? liveCaptureId(match) !== null : false"
          @take="take"
        >
          <DirectorSettings
            :desk="desk"
            :playable="playable"
            :sheets="sheets"
            :live="liveCaptureId(match) !== null"
          />
        </DirectorControls>
      </DirectorMonitors>
      <div class="director__work">
        <DirectorLibrary
          :desk="desk"
          :match="match"
          :analytics="analytics.data.value"
          :failed="Boolean(analytics.error.value)"
          :boards="boards"
          :sheets="sheets"
          :playable="playable"
          :moments="moments"
          :leaders="leaders"
          @latest="chooseLatest"
          @retry="analytics.refresh()"
        />
        <Transition name="panel">
          <DirectorPanel
            v-if="panelOpen"
            :desk="desk"
            :status="status"
            @close="panelOpen = false"
          />
        </Transition>
      </div>
      <DirectorStatusBar v-model:open="panelOpen" :status="status" />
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
 * The room is given out from the top: bar, monitors, status bar. The library gets the rest and is
 * the only thing that scrolls, so the take button is always in reach.
 */
.director {
  --gap: var(--s3);
  --side: max(var(--gap), env(safe-area-inset-left), env(safe-area-inset-right));
  --middle: clamp(248px, 21vw, 300px);
  /* Four rows of controls stand between the monitors. */
  --monitor: max(
    192px,
    min(calc((100vw - var(--side) * 2 - var(--gap) * 2 - var(--middle)) / 2 * 9 / 16), 41dvh)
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
  flex: 1;
  padding: var(--s2) var(--side) 0;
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
@media (max-aspect-ratio: 1 / 1) {
  .director {
    --monitor: calc((100vw - var(--side) * 2 - var(--gap)) / 2 * 9 / 16);
  }
}
</style>
