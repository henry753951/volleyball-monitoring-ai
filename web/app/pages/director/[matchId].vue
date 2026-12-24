<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { ChevronLeft, MonitorUp } from 'lucide-vue-next'
import { DEFAULT_CUE, sameScene, type StageReelKind, type StageScene } from '~/lib/stageLink'
import { openStageWindow } from '~/lib/stageWindow'
import {
  REEL_LABELS,
  reelSeconds,
  stageLeaders,
  stageMoments,
  stageReel,
  stageSheets,
} from '~/utils/stageHighlights'
import {
  playableRallies,
  stagePlayer,
  stageScore,
  stageSets,
  stageTeamRows,
  stageTeams,
} from '~/utils/stagePresentation'

definePageMeta({ layout: false })

const matchId = String(useRoute().params.matchId)
const state = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { refreshIntervalMs: 15_000 })
useCoachSocket()
const link = useStageLink(matchId, 'director')
const match = computed(() => state.data.value?.match ?? null)
useHead({ title: () => `導播台 · ${match.value?.title ?? 'VollyAI'}` })

const next = shallowRef<StageScene>({ kind: 'card' })
const nextCue = computed(() => ({
  ...DEFAULT_CUE,
  scorebug: link.cue.value.scorebug,
  colors: link.cue.value.colors,
  id: JSON.stringify(next.value),
  sceneId: JSON.stringify(next.value),
  scene: next.value,
}))
const blocked = ref(false)

function take(scene: StageScene = next.value) {
  link.send({ ...link.cue.value, scene, sceneId: crypto.randomUUID() })
}
/** The first press prepares, the second puts it on air. */
function pick(scene: StageScene) {
  if (sameScene(scene, next.value)) take(scene)
  else next.value = scene
}
function setOption(option: 'autoReplay' | 'scorebug', value: boolean) {
  link.send({ ...link.cue.value, [option]: value })
}
function setColor(side: 'home' | 'away', color: string) {
  link.send({ ...link.cue.value, colors: { ...link.cue.value.colors, [side]: color } })
}
async function openStage() {
  blocked.value = !(await openStageWindow(`/stage/${matchId}`))
}
useEventListener('keydown', event => {
  if (event.key !== 'Enter' || (event.target as HTMLElement).closest('button, a, input')) return
  event.preventDefault()
  take()
})
const onAir = shallowRef<StageScene | null>(null)
const cueState = (scene: StageScene) => ({
  next: sameScene(scene, next.value),
  air: onAir.value !== null && sameScene(scene, onAir.value),
})

type Tab = 'boards' | 'players' | 'rallies' | 'reels'
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'boards', label: '畫面' },
  { id: 'players', label: '球員' },
  { id: 'rallies', label: '回合' },
  { id: 'reels', label: '精彩' },
]
const tab = ref<Tab>('boards')

const teams = computed(() => (match.value ? stageTeams(match.value) : null))
const sheets = computed(() => (match.value ? stageSheets(match.value) : []))
const chosenSet = ref<number | null>(null)
const setNumber = computed(() => chosenSet.value ?? sheets.value.at(-1)?.setNumber ?? 1)
const sheet = computed(() => sheets.value.find(item => item.setNumber === setNumber.value) ?? null)
const playable = computed(
  () => new Set((match.value ? playableRallies(match.value) : []).map(rally => rally.id)),
)
const moments = computed(() =>
  match.value && analytics.data.value ? stageMoments(match.value, analytics.data.value) : [],
)
const leaders = computed(() =>
  match.value && analytics.data.value
    ? stageLeaders(match.value, analytics.data.value, moments.value)
    : null,
)

/**
 * Every board says what it would show right now. One without figures cannot be chosen, so an empty
 * board never reaches the audience.
 */
const boards = computed(() => {
  const current = match.value
  if (!current || !teams.value) return []
  const results = stageSets(current)
  const score = stageScore(current, null)
  const compared = analytics.data.value ? stageTeamRows(current, analytics.data.value) : []
  const spikes = compared.find(row => row.label === '殺球得分')
  const best = [...(leaders.value?.home ?? []), ...(leaders.value?.away ?? [])].toSorted(
    (left, right) => right.points - left.points,
  )[0]
  const items: { scene: StageScene; label: string; detail: string; empty?: boolean }[] = [
    { scene: { kind: 'live' }, label: '比賽畫面', detail: '直播或整場回放' },
    {
      scene: { kind: 'card' },
      label: '對戰卡',
      detail: `${teams.value.home.name} 對 ${teams.value.away.name}`,
    },
    {
      scene: { kind: 'sets' },
      label: '局數比分',
      detail: score ? `局數 ${score.home.sets}：${score.away.sets}` : '',
      empty: !results.some(set => set.home + set.away > 0),
    },
    {
      scene: { kind: 'flow', setNumber: setNumber.value },
      label: '本局走勢',
      detail: `第 ${setNumber.value} 局 ${results
        .filter(set => set.number === setNumber.value)
        .map(set => `${set.home}：${set.away}`)
        .join('')}`,
      empty: !sheet.value?.points.some(point => point.winner),
    },
    {
      scene: { kind: 'teams' },
      label: '兩隊比較',
      detail: spikes ? `殺球得分 ${spikes.home}：${spikes.away}` : '還沒有數據',
      empty: !compared.length,
    },
    {
      scene: { kind: 'leaders' },
      label: '得分排行',
      detail: best ? `#${best.jersey} ${best.points} 分領先` : '還沒有得分紀錄',
      empty: !best,
    },
  ]
  return items
})

const squads = computed(() => {
  const data = analytics.data.value
  if (!teams.value || !data) return []
  return (['home', 'away'] as const).map(side => ({
    side,
    team: teams.value![side],
    players: data.players
      .filter(player => player.team_id === teams.value![side].id)
      .flatMap(player => stagePlayer(data, player.roster_entry_id) ?? [])
      .toSorted((left, right) => Number(left.jersey) - Number(right.jersey)),
  }))
})

const reelSet = ref<number | null>(null)
const reels = computed(() =>
  (Object.keys(REEL_LABELS) as StageReelKind[]).map(reel => {
    const scene = { kind: 'reel', reel, setNumber: reelSet.value, rosterEntryId: null } as const
    const picked = stageReel(moments.value, scene)
    return { scene, label: REEL_LABELS[reel], count: picked.length, seconds: reelSeconds(picked) }
  }),
)
const playerReels = computed(() =>
  (['home', 'away'] as const).flatMap(side =>
    (leaders.value?.[side] ?? []).slice(0, 6).flatMap(player => {
      const scene = {
        kind: 'reel',
        reel: 'best',
        setNumber: reelSet.value,
        rosterEntryId: player.id,
      } as const
      const count = stageReel(moments.value, scene).length
      return count ? [{ side, player, scene, count }] : []
    }),
  ),
)
</script>

<template>
  <main
    class="director"
    :style="{ '--home': link.cue.value.colors.home, '--away': link.cue.value.colors.away }"
  >
    <header>
      <NuxtLink :to="`/matches/${matchId}/live`" aria-label="回到場次"
        ><ChevronLeft :size="22"
      /></NuxtLink>
      <h1>{{ match?.title ?? '導播台' }}</h1>
      <p :class="{ on: link.connected.value }" role="status">
        {{ link.connected.value ? link.showing.value : '大螢幕未開啟' }}
      </p>
      <button type="button" :class="{ call: !link.connected.value }" @click="openStage">
        <MonitorUp :size="19" />{{ link.connected.value ? '重開大螢幕' : '開啟大螢幕' }}
      </button>
    </header>
    <p v-if="blocked" class="director__notice" role="alert">
      瀏覽器擋下了新視窗。請允許這個網站開啟彈出式視窗，再按一次。
    </p>

    <div v-if="match" class="desk">
      <section class="monitors" aria-label="畫面">
        <figure class="air">
          <div>
            <StageProgram
              :match="match"
              :analytics="analytics.data.value"
              :cue="link.cue.value"
              @scene="onAir = $event"
            />
          </div>
          <figcaption>播出中</figcaption>
        </figure>
        <figure class="next">
          <div>
            <StageProgram :match="match" :analytics="analytics.data.value" :cue="nextCue" still />
          </div>
          <figcaption>下一個</figcaption>
        </figure>
        <button type="button" class="take" @click="take()">播出</button>
        <div class="options">
          <label v-for="option in ['scorebug', 'autoReplay'] as const" :key="option">
            <input
              type="checkbox"
              role="switch"
              :checked="link.cue.value[option]"
              @change="setOption(option, ($event.target as HTMLInputElement).checked)"
            />{{ option === 'scorebug' ? '角落比分' : '自動回放' }}
          </label>
        </div>
      </section>

      <section class="library" aria-label="可播出的內容">
        <nav role="tablist" aria-label="內容分類">
          <button
            v-for="item in TABS"
            :key="item.id"
            type="button"
            role="tab"
            :aria-selected="tab === item.id"
            @click="tab = item.id"
          >
            {{ item.label }}
          </button>
        </nav>

        <div v-if="tab === 'boards'" class="pane boards">
          <button
            v-for="item in boards"
            :key="item.label"
            type="button"
            class="cue"
            :class="cueState(item.scene)"
            :disabled="item.empty"
            @click="pick(item.scene)"
          >
            <strong>{{ item.label }}</strong
            ><span>{{ item.detail }}</span>
          </button>
        </div>

        <div v-else-if="tab === 'players'" class="pane squads">
          <section v-for="squad in squads" :key="squad.team.id" :class="squad.side">
            <header>
              <label
                ><input
                  type="color"
                  :value="link.cue.value.colors[squad.side]"
                  :aria-label="`${squad.team.name} 隊色`"
                  @change="setColor(squad.side, ($event.target as HTMLInputElement).value)"
              /></label>
              <h2>{{ squad.team.name }}</h2>
              <small>點色塊改隊色</small>
            </header>
            <div>
              <button
                v-for="item in squad.players"
                :key="item.id"
                type="button"
                class="cue jersey"
                :class="[
                  cueState({ kind: 'player', rosterEntryId: item.id }),
                  { idle: !item.total },
                ]"
                :aria-label="`${item.jersey} ${item.name}`"
                @click="pick({ kind: 'player', rosterEntryId: item.id })"
              >
                <b>{{ item.jersey }}</b
                ><span>{{ item.name }}</span>
              </button>
            </div>
            <p v-if="!squad.players.length">名單裡還沒有球員，到控制台編輯場次加入。</p>
          </section>
          <p v-if="!squads.length" class="empty">
            {{ analytics.error.value ? '球員資料載入失敗，會自動再試。' : '載入球員中' }}
          </p>
        </div>

        <div v-else-if="tab === 'rallies'" class="pane rallies">
          <div class="sets">
            <button
              v-for="item in sheets"
              :key="item.setNumber"
              type="button"
              :aria-pressed="item.setNumber === setNumber"
              @click="chosenSet = item.setNumber"
            >
              第 {{ item.setNumber }} 局
            </button>
            <p v-if="teams">
              <i class="home" />{{ teams.home.name }}<i class="away" />{{ teams.away.name }}
            </p>
          </div>
          <Scoresheet
            v-if="sheet"
            :points="sheet.points"
            :enabled="playable"
            :state="id => cueState({ kind: 'rally', rallyId: id })"
            @pick="pick({ kind: 'rally', rallyId: $event })"
          />
          <p v-else class="empty">標好第一個回合後，會出現在這裡。</p>
        </div>

        <div v-else class="pane reels">
          <div class="sets">
            <button type="button" :aria-pressed="reelSet === null" @click="reelSet = null">
              全場
            </button>
            <button
              v-for="item in sheets"
              :key="item.setNumber"
              type="button"
              :aria-pressed="item.setNumber === reelSet"
              @click="reelSet = item.setNumber"
            >
              第 {{ item.setNumber }} 局
            </button>
          </div>
          <div class="reels__kinds">
            <button
              v-for="item in reels"
              :key="item.scene.reel"
              type="button"
              class="cue"
              :class="cueState(item.scene)"
              :disabled="!item.count"
              @click="pick(item.scene)"
            >
              <strong>{{ item.label }}</strong
              ><span>{{ item.count ? `${item.count} 段，約 ${item.seconds} 秒` : '還沒有' }}</span>
            </button>
          </div>
          <h2 v-if="playerReels.length">個人集錦</h2>
          <div class="reels__players">
            <button
              v-for="item in playerReels"
              :key="item.player.id"
              type="button"
              class="cue solo"
              :class="[cueState(item.scene), item.side]"
              @click="pick(item.scene)"
            >
              <b>{{ item.player.jersey }}</b
              ><span>{{ item.player.name }}</span
              ><small>{{ item.count }} 段</small>
            </button>
          </div>
        </div>
      </section>
    </div>
    <p v-else class="empty" role="status">
      {{ state.error.value ? '讀不到這場比賽，請確認已登入。' : '載入比賽中' }}
    </p>
  </main>
</template>

<style scoped>
.director {
  --bar: 56px;
  --gap: 12px;
  --take: 58px;
  --options: 44px;
  --next: #34c27b;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--ink);
  color: var(--chalk);
  user-select: none;
}
.director button {
  min-height: 44px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.director button:focus-visible,
.director a:focus-visible,
.director input:focus-visible {
  outline: 2px solid var(--ball) !important;
  outline-offset: 2px;
}
.director > header {
  flex: none;
  height: calc(var(--bar) + env(safe-area-inset-top));
  box-sizing: border-box;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 16px;
  padding: env(safe-area-inset-top) var(--gap) 0 4px;
}
.director > header a {
  height: 44px;
  display: grid;
  place-items: center;
  color: var(--mist);
}
.director h1 {
  margin: 0;
  overflow: hidden;
  font-size: 0.98rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.director > header p {
  max-width: 34vw;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  overflow: hidden;
  color: var(--mist);
  font-size: 0.86rem;
  white-space: nowrap;
}
.director > header p::before {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: #ffffff40;
  content: '';
}
.director > header p.on {
  color: var(--chalk);
}
.director > header p.on::before {
  background: var(--onair);
  box-shadow: 0 0 10px var(--onair);
}
.director > header button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px;
  background: var(--ink-3);
  font-size: 0.9rem;
  font-weight: 600;
  white-space: nowrap;
}
.director > header button.call {
  background: var(--chalk);
  color: var(--ink);
}
.director__notice {
  margin: 0;
  padding: 10px 16px;
  background: #5b3a08;
}
.empty {
  margin: auto;
  color: var(--mist);
}

/* Both monitors, the take button and the options always fit the height of the window. */
.desk {
  --room: calc(
    100dvh - var(--bar) - env(safe-area-inset-top) - env(safe-area-inset-bottom) - var(--take) -
      var(--options) - var(--gap) * 4
  );
  --monitor: min(calc(var(--room) / 2), calc(42vw * 9 / 16));
  min-height: 0;
  flex: 1;
  display: flex;
  gap: 18px;
  padding: 0 var(--gap) calc(var(--gap) + env(safe-area-inset-bottom));
}
.monitors {
  width: calc(var(--monitor) * 16 / 9);
  flex: none;
  display: flex;
  flex-direction: column;
  gap: var(--gap);
}
.monitors figure {
  position: relative;
  height: var(--monitor);
  flex: none;
  margin: 0;
}
.monitors figure > div {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 4px;
}
.monitors figure::after {
  position: absolute;
  inset: 0;
  border: 2px solid var(--next);
  border-radius: 4px;
  content: '';
  pointer-events: none;
}
.monitors .air::after {
  border-color: var(--onair);
}
.monitors figcaption {
  position: absolute;
  right: 0;
  bottom: 0;
  padding: 3px 10px;
  border-radius: 4px 0;
  background: var(--next);
  color: var(--ink);
  font-size: 0.74rem;
  font-weight: 650;
}
.monitors .air figcaption {
  background: var(--onair);
  color: #fff;
}
.director .take {
  height: var(--take);
  flex: none;
  background: linear-gradient(#f3303a, #cf0f1a);
  box-shadow: inset 0 1px #ffffff4d;
  color: #fff;
  font-size: 1.15rem;
  font-weight: 650;
}
.director .take:active {
  background: #b30c16;
}
.options {
  height: var(--options);
  flex: none;
  display: flex;
  align-items: center;
  gap: 24px;
}
.options label {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: #cbd2da;
  font-size: 0.88rem;
  white-space: nowrap;
}
.options input {
  appearance: none;
  position: relative;
  width: 38px;
  height: 22px;
  margin: 0;
  border-radius: 11px;
  background: var(--ink-3);
  transition: background-color 0.15s;
}
.options input::after {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--mist);
  content: '';
  transition: transform 0.15s;
}
.options input:checked {
  background: #e9edf1;
}
.options input:checked::after {
  background: var(--ink);
  transform: translateX(16px);
}

.library {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}
.library nav {
  flex: none;
  display: flex;
  gap: 26px;
  margin-bottom: var(--gap);
  border-bottom: 1px solid var(--edge);
}
.library nav button {
  min-width: 44px;
  padding: 0 2px;
  margin-bottom: -1px;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  color: var(--mist);
  font-size: 1rem;
  font-weight: 600;
}
.library nav button[aria-selected='true'] {
  border-color: var(--chalk);
  color: var(--chalk);
}
.pane {
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior: contain;
  padding: 2px;
}
.director .cue {
  background: var(--ink-2);
  box-shadow: inset 0 1px #ffffff12;
}
@media (hover: hover) {
  .director .cue:hover:not(:disabled) {
    background: var(--ink-3);
  }
}
.director .cue.next {
  background: color-mix(in srgb, var(--next) 14%, var(--ink-2));
  box-shadow: inset 0 0 0 2px var(--next);
}
.director .cue.air {
  background: color-mix(in srgb, var(--onair) 16%, var(--ink-2));
  box-shadow: inset 0 0 0 2px var(--onair);
}
.director .cue:disabled {
  opacity: 0.4;
  cursor: default;
}
.library h2 {
  margin: 0;
  overflow: hidden;
  font-size: 0.95rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sets {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0 0 10px -12px;
}
.director .sets button {
  padding: 0 12px;
  color: var(--mist);
  font-size: 0.92rem;
  font-weight: 550;
}
.director .sets button[aria-pressed='true'] {
  color: var(--chalk);
  font-weight: 650;
}
.sets p {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 0 auto;
  overflow: hidden;
  color: var(--mist);
  font-size: 0.82rem;
  white-space: nowrap;
}
.sets i {
  width: 14px;
  height: 3px;
  flex: none;
  margin-left: 10px;
  background: var(--home);
}
.sets i.away {
  background: var(--away);
}

.boards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: minmax(70px, 118px);
  align-content: start;
  gap: 8px;
}
.boards button,
.reels__kinds button {
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  padding: 8px 18px;
  text-align: left;
}
.boards strong,
.reels__kinds strong {
  font-size: 1.06rem;
  font-weight: 620;
}
.boards span,
.reels__kinds span {
  overflow: hidden;
  color: var(--mist);
  font-size: 0.84rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.squads {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.squads section {
  min-width: 0;
}
.squads section header {
  height: 44px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.squads header label {
  width: 44px;
  height: 44px;
  flex: none;
  display: grid;
  place-items: center;
  margin-left: -8px;
}
.squads header input {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
.squads header input::-webkit-color-swatch-wrapper {
  padding: 0;
}
.squads header input::-webkit-color-swatch {
  border: 2px solid #ffffff73;
  border-radius: 50%;
}
.squads header small {
  margin-left: auto;
  overflow: hidden;
  color: var(--mist);
  font-size: 0.76rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.squads section > p {
  margin: 0;
  color: var(--mist);
  font-size: 0.88rem;
}
.squads section > div {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
  gap: 6px;
}
.director .jersey {
  --kit: var(--home);
  position: relative;
  min-width: 0;
  height: clamp(62px, 11dvh, 92px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  overflow: hidden;
  padding: 0 6px;
}
.director .away .jersey {
  --kit: var(--away);
}
.jersey::before {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 3px;
  background: var(--kit);
  content: '';
}
.director .jersey.idle {
  opacity: 0.4;
}
.jersey b,
.solo b {
  font-family: var(--figures);
  font-size: 1.5rem;
  font-weight: 660;
  line-height: 1;
}
.jersey span {
  max-width: 100%;
  overflow: hidden;
  color: var(--mist);
  font-size: 0.7rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reels__kinds {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 18px;
}
.reels__kinds button {
  min-height: 70px;
}
.reels__players {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 6px;
  margin-top: 10px;
}
.director .solo {
  --kit: var(--home);
  min-width: 0;
  min-height: 48px;
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  overflow: hidden;
  padding: 0 14px 0 10px;
  border-left: 3px solid var(--kit);
  border-radius: 3px 6px 6px 3px;
  text-align: left;
}
.director .solo.away {
  --kit: var(--away);
}
.solo b {
  font-size: 1.1rem;
  text-align: center;
}
.solo span {
  overflow: hidden;
  font-size: 0.88rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.solo small {
  color: var(--mist);
  font-size: 0.8rem;
}

/* Held upright: the monitors sit side by side above the library. */
@media (max-aspect-ratio: 1 / 1) {
  .desk {
    --monitor: calc((100vw - var(--gap) * 3) / 2 * 9 / 16);
    flex-direction: column;
    gap: 14px;
  }
  .monitors {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .director > header p {
    display: none;
  }
}
@media (max-width: 1100px) {
  .squads header small {
    display: none;
  }
}
</style>
