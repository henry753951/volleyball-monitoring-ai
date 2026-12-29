<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core'
import { ChevronLeft, SkipBack, SkipForward, X } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { hitVar } from '~/utils/replay/hitColors'
import type { FilmBall } from '~/utils/scout/scoutReport'
import type { RallyStory } from '~/utils/match/rallyStory'

/** The balls behind a figure: a large picture and the list of them. It lies over the page. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  balls: readonly FilmBall[]
  stories: ReadonlyMap<string, RallyStory>
  title: string
  number?: string | null
  side?: 'home' | 'away' | null
  tabs?: { value: string; label: string; count?: number; dot?: string }[]
  /** What narrows the list further; it can be taken away. */
  narrowed?: string | null
  /** Only this player gets a name in the picture. */
  focus?: string | null
  from: string
  /** The ball to begin with; otherwise the first. */
  start?: string | null
}>()
const tab = defineModel<string>('tab', { default: '' })
const emit = defineEmits<{ close: []; widen: [] }>()
defineSlots<{ bar?: (props: { ball: FilmBall }) => unknown; foot?: () => unknown }>()

const picked = ref<string | null>(props.start ?? null)
const ball = computed(
  () => props.balls.find(item => item.id === picked.value) ?? props.balls[0] ?? null,
)
/** Whoever pressed a figure wants to see it: the first ball starts by itself. */
const asked = ref(1)
function play(item: FilmBall) {
  picked.value = item.id
  asked.value += 1
}
const place = computed(() => props.balls.findIndex(item => item.id === ball.value?.id))
function step(by: 1 | -1) {
  const next = props.balls[place.value + by]
  if (next) play(next)
}
/** Several balls in a row can come from one rally. */
const AHEAD = 2
useNextClips(
  () => props.match,
  () => {
    const later = props.balls.slice(place.value + 1).map(item => item.rallyId)
    return [...new Set(later)].filter(id => id !== ball.value?.rallyId).slice(0, AHEAD)
  },
)
const goesOn = useLocalStorage('vollyai-plays-on', true, { initOnMounted: true })
const playing = ref(false)
/** Another selection starts at its first ball; the same balls in a new answer change nothing. */
const listKey = computed(() => props.balls.map(item => item.id).join())
watch(listKey, () => {
  if (props.balls.some(item => item.id === picked.value)) return
  picked.value = null
  asked.value += 1
})

const sets = computed(() => {
  const groups = new Map<number, FilmBall[]>()
  for (const item of props.balls) {
    const list = groups.get(item.setNumber)
    if (list) list.push(item)
    else groups.set(item.setNumber, [item])
  }
  return [...groups]
})
const scoreOf = (item: FilmBall) => props.stories.get(item.rallyId) ?? null

const list = useTemplateRef<HTMLElement>('list')
watch([ball, list], async () => {
  await nextTick()
  const box = list.value
  const row = box?.querySelector<HTMLElement>('[aria-current]')
  if (!box || !row) return
  const [line, room] = [row.getBoundingClientRect(), box.getBoundingClientRect()]
  if (line.top < room.top + 36 || line.bottom > room.bottom)
    box.scrollTo?.({
      top: box.scrollTop + line.top - room.top - (room.height - line.height) / 2,
      behavior: 'smooth',
    })
})

const back = useTemplateRef<HTMLElement>('back')
let before: Element | null = null
onMounted(() => {
  before = document.activeElement
  back.value?.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  if (before instanceof HTMLElement) before.focus({ preventScroll: true })
})
</script>

<template>
  <section class="film" role="dialog" :aria-label="title" @keydown.esc="emit('close')">
    <header class="film__head">
      <button
        ref="back"
        type="button"
        class="film__back"
        aria-label="關閉影片"
        @click="emit('close')"
      >
        <ChevronLeft :size="24" />
      </button>
      <CoachStatsShirt v-if="number" :number="number" :side="side" />
      <i v-else-if="side" class="film__kit" :style="{ background: `var(--${side})` }" />
      <h2>{{ title }}</h2>
      <UiTabs
        v-if="tabs?.length"
        v-model="tab"
        class="film__tabs"
        as="filter"
        variant="line"
        :options="tabs"
        aria-label="看哪些球"
      />
    </header>
    <div v-if="ball" class="film__body">
      <WatchRallyPlayer
        class="film__picture"
        :match="match"
        :analytics="ball.until === null ? analytics : null"
        :rally-id="ball.rallyId"
        :at="ball.at"
        :until="ball.until"
        :asked="asked"
        :focus="focus"
        :from="from"
        @playing="playing = $event"
        @ended="goesOn && step(1)"
      >
        <template #bar>
          <UiIconButton label="上一球" :disabled="place < 1" @click="step(-1)"
            ><SkipBack :size="19"
          /></UiIconButton>
          <UiIconButton label="下一球" :disabled="place >= balls.length - 1" @click="step(1)"
            ><SkipForward :size="19"
          /></UiIconButton>
          <slot name="bar" :ball="ball" />
        </template>
      </WatchRallyPlayer>
      <div class="film__side">
        <button v-if="narrowed" type="button" class="film__narrowed" @click="emit('widen')">
          <span>{{ narrowed }}</span
          ><X :size="18" aria-hidden="true" /><span class="sr-only">看全部</span>
        </button>
        <div ref="list" class="film__list">
          <template v-for="[setNumber, group] in sets" :key="setNumber">
            <h3>
              第 {{ setNumber }} 局<span>{{ group.length }} 球</span>
            </h3>
            <button
              v-for="item in group"
              :key="item.id"
              type="button"
              class="ball"
              :class="scoreOf(item)?.side"
              :aria-current="item.id === ball.id || undefined"
              @click="play(item)"
            >
              <span v-if="scoreOf(item)" class="ball__score"
                ><b>{{ scoreOf(item)!.home }}</b
                ><b>{{ scoreOf(item)!.away }}</b></span
              ><span v-else class="ball__score" />
              <span class="ball__copy"
                ><strong
                  ><i
                    :class="{ fault: item.fault }"
                    :style="{ '--hit': item.kind ? hitVar(item.kind) : 'var(--line-2)' }"
                  />{{ item.head }}</strong
                ><small v-if="item.player"
                  ><b>{{ item.player.jersey }}</b
                  >{{ item.player.name }}</small
                ><small v-else>第 {{ item.ordinal }} 球</small></span
              >
            </button>
          </template>
        </div>
        <footer v-if="$slots.foot" class="film__foot"><slot name="foot" /></footer>
      </div>
    </div>
    <UiState v-else title="這裡沒有球" line="換一種球，或看全場。" />
  </section>
</template>

<style scoped>
.film {
  position: absolute;
  z-index: 5;
  inset: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  background: var(--bg);
}
.film__head {
  min-width: 0;
  min-height: 60px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4) 0 var(--s2);
  border-bottom: 1px solid var(--line);
}
.film__back {
  width: var(--tap-lg);
  height: var(--tap-lg);
  display: grid;
  flex: none;
  place-items: center;
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: var(--text);
  cursor: pointer;
}
.film__back:active {
  background: var(--surface-2);
}
.film__kit {
  width: 5px;
  height: 32px;
  flex: none;
}
.film h2 {
  min-width: 0;
  overflow: hidden;
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.film__tabs {
  min-width: 50%;
  flex: 1 1 60%;
  margin-left: var(--s3);
}
.film__tabs :deep(.ui-tabs__trigger) {
  min-height: var(--tap);
  font-size: var(--text-md);
}
.film__body {
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(280px, 29vw, 360px);
}
.film__side {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--line);
}
.film__list {
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.film__list h3 {
  position: sticky;
  z-index: 1;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0;
  padding: 0 var(--s4);
  background: var(--surface);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  line-height: 34px;
}
.film__list h3 span {
  color: var(--text-2);
  font-weight: var(--weight);
}
.film__narrowed {
  min-height: var(--tap-lg);
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  padding: 0 var(--s4);
  border: 0;
  border-bottom: 1px solid var(--line);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: var(--weight-strong);
  text-align: left;
  cursor: pointer;
}
.film__foot {
  flex: none;
  padding: var(--s3) var(--s4) var(--s2);
  border-top: 1px solid var(--line);
}
/* The same line as in the list of rallies: the score, how it ended, and who. */
.ball {
  width: 100%;
  min-height: 56px;
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  content-visibility: auto;
  contain-intrinsic-size: auto 56px;
  transition: background-color var(--t-fast) ease-out;
}
.ball:active,
.ball[aria-current] {
  background: var(--surface-2);
}
.ball:focus-visible {
  outline-offset: -2px;
}
.ball__score {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  font-family: var(--figures);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.ball__score b {
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: var(--text-2);
  font-weight: 500;
}
.ball.home .ball__score b:first-child {
  background: var(--home);
  color: var(--home-ink, #fff);
  font-weight: var(--weight-figure);
}
.ball.away .ball__score b:last-child {
  background: var(--away);
  color: var(--away-ink, #fff);
  font-weight: var(--weight-figure);
}
.ball__copy {
  min-width: 0;
  display: grid;
  gap: 1px;
  line-height: 1.3;
}
.ball__copy strong {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.ball__copy i {
  width: 8px;
  height: 8px;
  box-sizing: border-box;
  flex: none;
  border: 2px solid var(--hit);
  border-radius: 50%;
  background: var(--hit);
}
.ball__copy i.fault {
  background: transparent;
}
.ball__copy small {
  overflow: hidden;
  padding-left: 15px;
  color: var(--text-2);
  font-size: var(--text-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ball__copy small b {
  margin-right: 6px;
  color: var(--text);
  font-family: var(--figures);
  font-weight: var(--weight-strong);
}
/* Held upright: the picture across the whole width, the balls below it. */
@media (max-width: 900px) and (orientation: portrait) {
  .film__head {
    flex-wrap: wrap;
    row-gap: 0;
  }
  .film h2 {
    flex: 1;
    line-height: 56px;
  }
  .film__tabs {
    flex: 1 0 100%;
    margin: 0;
  }
  .film__body {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
  }
  .film__side {
    border-top: 1px solid var(--line);
    border-left: 0;
  }
}
@media (min-width: 761px) and (max-width: 900px) and (orientation: portrait) {
  .film__body {
    grid-template-rows: calc(100vw * 0.5625 + 156px) minmax(0, 1fr);
  }
}
@media (max-width: 760px) {
  .film__head {
    min-height: 0;
    padding-right: 0;
  }
  .film h2 {
    line-height: 48px;
  }
  .film__foot {
    padding: var(--s2) var(--s3);
  }
}
</style>
