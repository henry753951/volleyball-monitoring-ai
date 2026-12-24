<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { ChevronLeft, MonitorUp, Play } from 'lucide-vue-next'
import type { CoachRally } from '~/lib/coachDomain'
import { DEFAULT_CUE, sameScene, type StageScene } from '~/lib/stageLink'
import { openStageWindow } from '~/lib/stageWindow'
import { playableRallies, stagePlayer, stageSets, stageTeams } from '~/utils/stagePresentation'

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
  id: JSON.stringify(next.value),
  sceneId: JSON.stringify(next.value),
  scene: next.value,
}))
const blocked = ref(false)

const SCENES: ReadonlyArray<{ scene: StageScene; label: string }> = [
  { scene: { kind: 'live' }, label: '比賽畫面' },
  { scene: { kind: 'card' }, label: '對戰卡' },
  { scene: { kind: 'sets' }, label: '局數比分' },
  { scene: { kind: 'teams' }, label: '兩隊比較' },
]

function take(scene: StageScene = next.value) {
  const { autoReplay, scorebug } = link.cue.value
  link.send({ autoReplay, scene, sceneId: crypto.randomUUID(), scorebug })
}
function pick(scene: StageScene) {
  if (sameScene(scene, next.value)) take(scene)
  else next.value = scene
}
function setOption(option: 'autoReplay' | 'scorebug', value: boolean) {
  const { autoReplay, scene, sceneId, scorebug } = link.cue.value
  link.send({ autoReplay, scene, sceneId, scorebug, [option]: value })
}
async function openStage() {
  blocked.value = !(await openStageWindow(`/stage/${matchId}`))
}
useEventListener('keydown', event => {
  if (event.key !== 'Enter' || (event.target as HTMLElement).closest('button, a, input')) return
  event.preventDefault()
  take()
})

const squads = computed(() => {
  const teams = match.value && stageTeams(match.value)
  const data = analytics.data.value
  if (!teams || !data) return []
  return (['home', 'away'] as const).map(side => ({
    side,
    team: teams[side],
    players: data.players
      .filter(player => player.team_id === teams[side].id)
      .flatMap(player => stagePlayer(data, player.roster_entry_id) ?? [])
      .toSorted((left, right) => right.total - left.total),
  }))
})
const setFilter = ref<number | null>(null)
const sets = computed(() => (match.value ? stageSets(match.value) : []))
const rallies = computed(() =>
  match.value
    ? playableRallies(match.value)
        .filter(rally => setFilter.value === null || rally.display_set_number === setFilter.value)
        .toReversed()
    : [],
)
function rallyWinner(rally: CoachRally) {
  const teams = match.value && stageTeams(match.value)
  if (!teams || !rally.scoring_team_id) return null
  return rally.scoring_team_id === teams.home.id ? 'home' : 'away'
}
const isNext = (scene: StageScene) => sameScene(scene, next.value)
const onAir = (scene: StageScene) => sameScene(scene, link.cue.value.scene)
</script>

<template>
  <main class="director">
    <header>
      <NuxtLink :to="`/matches/${matchId}/live`"><ChevronLeft :size="20" />場次</NuxtLink>
      <h1>{{ match?.title ?? '導播台' }}</h1>
      <p :class="{ on: link.connected.value }" role="status">
        {{ link.connected.value ? `大螢幕：${link.showing.value}` : '大螢幕尚未開啟' }}
      </p>
      <button type="button" @click="openStage"><MonitorUp :size="19" />開啟大螢幕</button>
    </header>
    <p v-if="blocked" class="director__notice" role="alert">
      瀏覽器擋下了新視窗，請允許這個網站開啟彈出式視窗後再按一次。
    </p>
    <div v-if="match" class="director__body">
      <section class="monitors" aria-label="畫面">
        <figure class="monitor monitor--air">
          <figcaption>播出中</figcaption>
          <StageProgram :match="match" :analytics="analytics.data.value" :cue="link.cue.value" />
        </figure>
        <figure class="monitor">
          <figcaption>準備</figcaption>
          <StageProgram :match="match" :analytics="analytics.data.value" :cue="nextCue" still />
        </figure>
        <button type="button" class="take" @click="take()"><Play :size="24" />播出</button>
        <div class="options">
          <label
            ><input
              type="checkbox"
              :checked="link.cue.value.scorebug"
              @change="setOption('scorebug', ($event.target as HTMLInputElement).checked)"
            />顯示比分</label
          >
          <label
            ><input
              type="checkbox"
              :checked="link.cue.value.autoReplay"
              @change="setOption('autoReplay', ($event.target as HTMLInputElement).checked)"
            />新回合分析完自動回放</label
          >
        </div>
      </section>

      <section class="sources" aria-label="可播出的內容">
        <div class="scenes">
          <button
            v-for="item in SCENES"
            :key="item.label"
            type="button"
            :class="{ next: isNext(item.scene), air: onAir(item.scene) }"
            :aria-pressed="isNext(item.scene)"
            @click="pick(item.scene)"
          >
            {{ item.label }}
          </button>
        </div>

        <div class="squads">
          <section v-for="squad in squads" :key="squad.team.id" :class="squad.side">
            <h2>{{ squad.team.name }}</h2>
            <div class="squad">
              <button
                v-for="player in squad.players"
                :key="player.id"
                type="button"
                :class="{
                  next: isNext({ kind: 'player', rosterEntryId: player.id }),
                  air: onAir({ kind: 'player', rosterEntryId: player.id }),
                }"
                :aria-pressed="isNext({ kind: 'player', rosterEntryId: player.id })"
                @click="pick({ kind: 'player', rosterEntryId: player.id })"
              >
                <b>{{ player.jersey }}</b
                ><span
                  >{{ player.name
                  }}<small>{{ player.total ? `${player.total} 擊球` : '沒有紀錄' }}</small></span
                >
              </button>
            </div>
          </section>
          <p v-if="!squads.length">
            {{ analytics.error.value ? '球員資料載入失敗' : '載入球員中' }}
          </p>
        </div>

        <div class="rallies">
          <div class="rallies__sets">
            <h2>回合回放</h2>
            <button type="button" :class="{ next: setFilter === null }" @click="setFilter = null">
              全部
            </button>
            <button
              v-for="set in sets"
              :key="set.number"
              type="button"
              :class="{ next: setFilter === set.number }"
              @click="setFilter = set.number"
            >
              第 {{ set.number }} 局
            </button>
          </div>
          <ol>
            <li v-for="rally in rallies" :key="rally.id">
              <button
                type="button"
                :class="[
                  rallyWinner(rally),
                  {
                    next: isNext({ kind: 'rally', rallyId: rally.id }),
                    air: onAir({ kind: 'rally', rallyId: rally.id }),
                  },
                ]"
                :aria-pressed="isNext({ kind: 'rally', rallyId: rally.id })"
                @click="pick({ kind: 'rally', rallyId: rally.id })"
              >
                <small>第 {{ rally.display_set_number }} 局</small><b>{{ rally.display_ordinal }}</b
                ><small>{{ rally.submission.contact_count }} 擊球</small>
              </button>
            </li>
          </ol>
        </div>
      </section>
    </div>
    <p v-else class="director__empty" role="status">
      {{ state.error.value ? '讀不到這場比賽' : '載入比賽中' }}
    </p>
  </main>
</template>

<style scoped>
.director {
  --home: #1f7bff;
  --away: #ff4a3d;
  --line: #ffffff1f;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #10151d;
  color: #eef2f7;
  font-family:
    system-ui,
    -apple-system,
    'PingFang TC',
    'Noto Sans TC',
    sans-serif;
}
.director button,
.director header a {
  min-height: 44px;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.director button:focus-visible,
.director a:focus-visible,
.director input:focus-visible {
  outline: 3px solid #ffd60a;
  outline-offset: 2px;
}
.director header {
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 18px;
  padding: calc(8px + env(safe-area-inset-top)) 18px 8px;
  border-bottom: 1px solid var(--line);
}
.director header a {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #b9c4d1;
  text-decoration: none;
}
.director h1 {
  margin: 0;
  overflow: hidden;
  font-size: 1.05rem;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.director header p {
  margin: 0;
  color: #ffb4a8;
  font-size: 0.9rem;
}
.director header p.on {
  color: #7fe0a7;
}
.director header button,
.take {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 0 18px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #222b38;
  font-weight: 650;
}
.director__notice {
  margin: 0;
  padding: 10px 18px;
  background: #5a2a12;
}
.director__empty {
  margin: auto;
}
.director__body {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: minmax(300px, 0.62fr) minmax(0, 1fr);
}
.monitors {
  min-height: 0;
  display: grid;
  align-content: start;
  gap: 14px;
  padding: 16px;
  overflow: auto;
  border-right: 1px solid var(--line);
}
.monitor {
  position: relative;
  margin: 0;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border: 3px solid #35b46f;
  border-radius: 8px;
}
.monitor--air {
  border-color: #e5202e;
}
.monitor figcaption {
  position: absolute;
  z-index: 2;
  bottom: 0;
  left: 0;
  padding: 3px 12px;
  background: #35b46f;
  color: #06150c;
  font-size: 0.8rem;
  font-weight: 700;
}
.monitor--air figcaption {
  background: #e5202e;
  color: #fff;
}
.director .take {
  min-height: 64px;
  border: 0;
  background: #e5202e;
  font-size: 1.35rem;
  font-weight: 750;
}
.take:active {
  background: #b51722;
}
.options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 22px;
}
.options label {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 0.92rem;
}
.options input {
  width: 20px;
  height: 20px;
  accent-color: #ffd60a;
}
.sources {
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
}
.sources button {
  border: 2px solid transparent;
  border-radius: 8px;
  background: #1b2330;
}
.sources button:hover {
  background: #252f3e;
}
.sources button.air {
  border-color: #e5202e;
}
.sources button.next {
  border-color: #35b46f;
}
.sources h2 {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 700;
}
.scenes {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding: 16px;
  border-bottom: 1px solid var(--line);
}
.scenes button {
  min-height: 56px;
  font-weight: 650;
}
.squads {
  min-height: 0;
  display: grid;
  align-items: start;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  padding: 14px 16px;
  overflow: auto;
}
.squads h2 {
  position: sticky;
  z-index: 1;
  top: -14px;
  margin: 0 0 8px;
  padding: 8px 0;
  background: #10151d;
}
.squad {
  display: grid;
  gap: 6px;
}
.squad button {
  min-height: 54px;
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  align-items: center;
  overflow: hidden;
  padding: 0;
  text-align: left;
}
.squad b {
  align-self: stretch;
  display: grid;
  place-items: center;
  background: var(--home);
  color: #fff;
  font-size: 1.35rem;
  font-variant-numeric: tabular-nums;
}
.away .squad b {
  background: #d63a2f;
}
.squad span {
  min-width: 0;
  overflow: hidden;
  padding: 0 12px;
  font-size: 0.92rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.squad small {
  display: block;
  color: #a9b5c3;
  font-size: 0.78rem;
  font-weight: 500;
}
.rallies {
  padding: 12px 16px calc(14px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
}
.rallies__sets {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.rallies__sets h2 {
  margin-right: auto;
}
.rallies__sets button {
  padding: 0 14px;
  font-size: 0.88rem;
}
.rallies ol {
  display: flex;
  gap: 8px;
  margin: 0;
  padding: 0 0 4px;
  overflow-x: auto;
  list-style: none;
}
.rallies li button {
  width: 82px;
  min-height: 82px;
  display: grid;
  place-content: center;
  justify-items: center;
  box-shadow: inset 0 -5px #48566a;
}
.rallies li button.home {
  box-shadow: inset 0 -5px var(--home);
}
.rallies li button.away {
  box-shadow: inset 0 -5px var(--away);
}
.rallies b {
  font-size: 1.4rem;
  line-height: 1.15;
}
.rallies small {
  color: #b9c4d1;
  font-size: 0.75rem;
}
@media (max-width: 820px) {
  .director__body {
    display: block;
    overflow: auto;
  }
  .director header {
    grid-template-columns: auto 1fr auto;
  }
  .director header p {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
</style>
