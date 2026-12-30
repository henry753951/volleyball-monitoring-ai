<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  STAGE_JUMP,
  type StageLayers,
  type StagePictureMessage,
  type StageScene,
  type TeamColors,
} from '~/lib/stage/stageLink'
import { ballOnFilm, ballsOf, type PlayerBalls, type StageBall } from '~/utils/stage/stageBalls'
import { distributionScene } from '~/utils/stage/stageDistribution'
import type { Side } from '~/utils/stage/stageHighlights'
import { rallyClipUrl, type StagePlayerCard } from '~/utils/stage/stagePresentation'

/**
 * A player and every ball they set or attacked after a serve, laid out by how the serve was
 * received: so it is seen who gets the ball in which situation. A press on one plays it on the left.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  player: StagePlayerCard
  balls: PlayerBalls
  side: Side
  points: number
  layers: StageLayers
  colors: TeamColors
  level: number
  still?: boolean
  mirror?: boolean
  picture?: StagePictureMessage | null
}>()
const jump = inject(STAGE_JUMP, null)
const { rows } = useScouting(
  () => props.match,
  () => props.analytics,
)
const groups = computed(() =>
  ballsOf(rows.value, props.match, props.analytics, props.player.id, props.balls),
)
const total = computed(() => groups.value.reduce((sum, group) => sum + group.balls.length, 0))
const playing = computed(() => ballOnFilm(groups.value, props.balls))
const rallies = computed(() => new Map(props.match.rallies.map(rally => [rally.id, rally])))
const clipOf = (ball: StageBall) => {
  const rally = rallies.value.get(ball.rallyId)
  return rally ? rallyClipUrl(rally) : null
}
const src = computed(() => playing.value && clipOf(playing.value))
/** Whoever points at a ball is about to press it. */
function near(ball: StageBall) {
  const url = clipOf(ball)
  if (jump && url) prefetchClips([url], 'soon')
}

const sceneOf = (change: Partial<PlayerBalls>): StageScene => ({
  kind: 'player',
  rosterEntryId: props.player.id,
  balls: { ...props.balls, ...change },
})
const fits = (ball: StageBall) => !props.balls.with || ball.other?.id === props.balls.with
const setNumbers = computed(() =>
  [...new Set(rows.value.map(row => row.setNumber))].toSorted((a, b) => a - b),
)
const setTabs = computed(() => [
  { value: null, label: '全場' },
  ...setNumbers.value.map(value => ({ value, label: `第 ${value} 局` })),
])
const setWord = computed(
  () => setTabs.value.find(tab => tab.value === props.balls.set)?.label ?? '全場',
)
/** The board they came from, with this setter in the middle. */
const board = computed(() => {
  const { show, set } = props.balls
  const setter = show === 'sets' ? props.player.id : props.balls.with
  return distributionScene(props.match, props.analytics, rows.value, {
    set,
    home: props.side === 'home' ? setter : null,
    away: props.side === 'away' ? setter : null,
  })
})
const words = computed(() =>
  props.balls.show === 'sets'
    ? { title: '接發後的舉球', other: '舉給' }
    : { title: '接發後的攻擊', other: '舉球' },
)
const caption = computed(() => {
  const ball = playing.value
  if (!ball) return null
  const { winnerTeamId } = ball
  const group = groups.value.find(item => item.kind === ball.pass)
  return {
    place: `第 ${ball.setNumber} 局 第 ${ball.ordinal} 球`,
    pass: ball.pass ? group?.label : '',
    other: ball.other ? `${words.value.other} ${ball.other.number} 號` : '',
    result: ball.won
      ? '直接得分'
      : winnerTeamId
        ? winnerTeamId === props.player.teamId
          ? '這球拿下'
          : '這球丟分'
        : '',
  }
})

const list = useTemplateRef<HTMLElement>('list')
watch(
  () => [playing.value?.rallyId, total.value],
  async () => {
    await nextTick()
    const [box, ball] = [list.value, list.value?.querySelector<HTMLElement>('.on')]
    // Not scrollIntoView: that would move the stage itself.
    if (!box || !ball) return
    const [top, bottom] = [ball.offsetTop, ball.offsetTop + ball.offsetHeight]
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight)
      box.scrollTop = top - box.clientHeight / 2
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <div class="balls" :class="side">
    <template v-if="playing">
      <StageBallFilm
        class="film"
        :match="match"
        :analytics="analytics"
        :layers="layers"
        :colors="colors"
        :level="level"
        :src="src"
        :ball="playing"
        :still="still"
        :mirror="mirror"
        :picture="picture"
      />
      <p v-if="caption" class="caption">
        <b>{{ caption.place }}</b>
        <span>{{ [caption.pass, caption.other, caption.result].filter(Boolean).join('　') }}</span>
        <StageJump v-if="jump" :to="{ kind: 'rally', rallyId: playing.rallyId }" what="播整個回合"
          ><em>看整球</em></StageJump
        >
      </p>
    </template>
    <StagePlayerFigures :player="player" :points="points" />
    <section>
      <header>
        <h2>
          {{ words.title }}<small>{{ total }} 球</small>
        </h2>
        <nav v-if="jump">
          <StageJump v-if="board" class="back" :to="board" what="回到舉球分配">舉球分配</StageJump>
          <StageJump
            v-for="tab in setTabs"
            :key="tab.label"
            :to="sceneOf({ set: tab.value, rallyId: null })"
            :class="{ on: tab.value === balls.set }"
            >{{ tab.label }}</StageJump
          >
        </nav>
        <span v-else>{{ setWord }}</span>
      </header>
      <p v-if="!total" class="none">沒有這樣的球</p>
      <div v-else ref="list" class="list">
        <article v-for="group in groups" :key="group.label" :class="group.kind ?? 'other'">
          <h3>
            {{ group.label }}<small>{{ group.balls.length }} 球</small>
          </h3>
          <p class="others">
            <StageJump
              v-for="other in group.others"
              :key="other.id"
              :to="sceneOf({ with: balls.with === other.id ? null : other.id, rallyId: null })"
              what="只看這位"
              :class="{ off: balls.with && balls.with !== other.id }"
              ><b>{{ other.number }}</b
              ><small>{{ other.count }}</small></StageJump
            >
          </p>
          <div class="tiles">
            <StageJump
              v-for="ball in group.balls"
              :key="ball.rallyId"
              class="tile"
              :to="sceneOf({ rallyId: ball.rallyId })"
              :what="`看第 ${ball.setNumber} 局第 ${ball.ordinal} 球`"
              :class="{ on: ball.rallyId === playing?.rallyId, won: ball.won, off: !fits(ball) }"
              @pointerenter="near(ball)"
            >
              <b>{{ ball.other?.number ?? '?' }}</b>
              <small>{{ ball.setNumber }}局 {{ ball.ordinal }}</small>
            </StageJump>
          </div>
        </article>
      </div>
      <footer v-if="total"><i />直接得分</footer>
    </section>
  </div>
</template>

<style scoped>
.balls {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  inset: 0;
  background: #0b0d10;
  color: var(--chalk);
  line-height: 1;
}
.balls.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.film {
  top: 36px;
  left: 110px;
  width: 960px;
  height: 540px;
}
.caption {
  position: absolute;
  top: 520px;
  left: 110px;
  z-index: 1;
  box-sizing: border-box;
  width: 960px;
  height: 56px;
  display: flex;
  align-items: center;
  gap: 22px;
  margin: 0;
  padding: 0 0 0 22px;
  background: #0b0d10d9;
  font-size: 26px;
}
.caption b {
  font-weight: 760;
}
.caption span {
  min-width: 0;
  flex: 1;
  color: #d5dbe2;
  font-weight: 600;
  white-space: nowrap;
}
.caption em {
  height: 56px;
  display: grid;
  place-items: center;
  padding: 0 24px;
  background: var(--kit);
  color: var(--kit-ink);
  font-style: normal;
  font-weight: 720;
}
section {
  position: absolute;
  top: 36px;
  right: 60px;
  bottom: 40px;
  width: 720px;
  display: flex;
  flex-direction: column;
  animation: rise var(--board-in) 0.12s both;
}
header {
  flex: none;
  display: grid;
  gap: 24px;
}
h2,
h3 {
  margin: 0;
}
h2 {
  font-size: 50px;
  font-weight: 780;
}
h2 small,
h3 small {
  margin-left: 18px;
  color: #c3cad3;
  font-size: 0.62em;
  font-weight: 600;
}
header > span {
  color: #c3cad3;
  font-size: 28px;
  font-weight: 600;
}
nav {
  display: flex;
  gap: 8px;
}
nav > * {
  height: 52px;
  padding: 0 20px;
  background: #ffffff14;
  color: #d5dbe2;
  font-size: 25px;
  font-weight: 660;
}
nav > .on {
  background: var(--chalk);
  color: #0b0d10;
}
nav > .back {
  margin-right: 14px;
}
.back::before {
  margin-right: 10px;
  content: '‹';
}
.list {
  position: relative;
  min-height: 0;
  flex: 1;
  margin-top: 26px;
  overflow: hidden auto;
  scrollbar-width: none;
}
article {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 14px 26px;
  padding: 20px 0 24px;
  border-top: 2px solid #ffffff26;
}
h3 {
  font-size: 34px;
  font-weight: 740;
}
.others {
  display: flex;
  justify-content: flex-end;
  gap: 18px;
  margin: 0;
}
.others > * {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 6px 4px;
}
.others b {
  font-size: 34px;
  font-stretch: 86%;
  font-weight: 830;
}
.others small {
  color: #c3cad3;
  font-size: 24px;
  font-weight: 600;
}
.tiles {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 8px;
}
.tile {
  height: 84px;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 7px;
  box-sizing: border-box;
  border: 3px solid color-mix(in srgb, var(--kit) 62%, #0b0d10);
  background: color-mix(in srgb, var(--kit) 13%, #0b0d10);
}
.tile b {
  font-size: 40px;
  font-stretch: 86%;
  font-weight: 830;
}
.tile small {
  color: #d5dbe2;
  font-size: 20px;
  font-weight: 620;
}
.tile.won {
  border-color: var(--kit);
  background: var(--kit);
  color: var(--kit-ink);
}
.tile.won small {
  color: inherit;
}
.tile.on {
  outline: 5px solid var(--chalk);
  outline-offset: -5px;
}
.off {
  opacity: 0.26;
}
.none {
  margin: 60px 0;
  color: #c3cad3;
  font-size: 32px;
}
footer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 14px;
  color: #c3cad3;
  font-size: 23px;
  font-weight: 600;
}
footer i {
  width: 26px;
  height: 20px;
  background: var(--kit);
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
