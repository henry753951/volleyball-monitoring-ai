<script setup lang="ts">
import { MonitorPlay, RotateCcw, X } from 'lucide-vue-next'
import type { CoachRally } from '~/lib/coachDomain'
import { coachRallyContactCount } from '~/utils/coachPresentation'
import { liveCaptureId, stageScore, stageSets } from '~/utils/stagePresentation'

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const coach = useCoachMatchState(matchId)
const match = computed(() => coach.data.value?.match ?? null)
const latestRally = computed(() => match.value?.rallies[0] ?? null)
const teamById = computed(() => new Map((match.value?.teams ?? []).map(team => [team.id, team])))
const feed = computed(() =>
  (match.value?.rallies ?? []).toSorted(
    (left, right) =>
      right.display_set_number - left.display_set_number ||
      right.display_ordinal - left.display_ordinal,
  ),
)
const isLive = ref(false)
const onAir = computed(() => match.value !== null && liveCaptureId(match.value) !== null)
const playing = shallowRef<CoachRally | null>(null)
const score = computed(() => (match.value ? stageScore(match.value, playing.value, false) : null))
const setResults = computed(() => (match.value ? stageSets(match.value) : []))
const announcedRally = shallowRef<typeof latestRally.value>(null)
let initialRallyId: string | null = null

watch(
  () => latestRally.value?.id ?? null,
  (id, previous) => {
    if (!id) return
    if (initialRallyId === null) {
      initialRallyId = id
      return
    }
    if (previous && id !== previous) announcedRally.value = latestRally.value
  },
)

function scoreLabel() {
  if (!score.value) return '場次'
  const { away, home } = score.value
  return `${home.team.name} ${home.points} 比 ${away.points} ${away.team.name}`
}
</script>

<template>
  <section class="live-board" :aria-label="scoreLabel()">
    <div v-if="coach.pending.value" class="live-board__loading" aria-busy="true" />
    <div v-else-if="coach.error.value && !match" class="live-board__state" role="alert">
      <strong>無法載入場次</strong><span>{{ coach.error.value.message }}</span
      ><button type="button" @click="coach.refresh">重試</button>
    </div>
    <div v-else-if="!match" class="live-board__state">找不到場次。</div>
    <template v-else>
      <div v-if="score" class="score-ribbon">
        <div v-for="side in ['home', 'away'] as const" :key="side" class="team" :class="side">
          <span>{{ score[side].team.name }}</span
          ><b>{{ score[side].points }}</b>
        </div>
        <div class="score-ribbon__sets">
          <strong :class="{ live: isLive }">{{
            isLive ? '直播中' : onAir ? '連接中' : '比賽回放'
          }}</strong>
          <ol>
            <li
              v-for="set in setResults"
              :key="set.number"
              :class="[set.winner, { current: set.number === score.setNumber }]"
            >
              <small>第 {{ set.number }} 局</small>{{ set.home }}:{{ set.away }}
            </li>
          </ol>
        </div>
      </div>

      <div class="live-stage">
        <div class="live-video">
          <StageLive :match="match" @live="isLive = $event" @rally="playing = $event" />
          <p v-if="playing" class="live-video__label">
            第 {{ playing.display_set_number }} 局 · 第 {{ playing.display_ordinal }} 回合
          </p>
          <NuxtLink class="live-video__director" :to="`/director/${matchId}`"
            ><MonitorPlay :size="18" />投到大螢幕</NuxtLink
          >
        </div>

        <aside class="live-feed" aria-label="最近回合">
          <div class="live-feed__header">
            <strong>最近回合</strong><NuxtLink :to="`/matches/${matchId}/rallies`">全部</NuxtLink>
          </div>
          <UiScrollArea class="live-feed__scroll">
            <div>
              <ol>
                <li v-for="rally in feed" :key="rally.id">
                  <NuxtLink :to="`/matches/${matchId}/replay/${rally.id}`">
                    <span
                      ><b>回合 {{ rally.display_ordinal }}</b
                      ><small>第 {{ rally.set_number }} 局</small></span
                    >
                    <span class="live-feed__result"
                      ><strong>{{
                        teamById.get(rally.submission.scoring_team_id ?? '')?.shortName ||
                        (rally.submission.score_resolution === 'unknown' ? '結果待確認' : '—')
                      }}</strong
                      ><small>{{ coachRallyContactCount(rally) }} 擊球</small></span
                    >
                    <i :class="`state-${rally.processing_status}`" />
                  </NuxtLink>
                </li>
              </ol>
              <p v-if="!match.rallies.length">尚無回合</p>
            </div>
          </UiScrollArea>
        </aside>
      </div>
    </template>

    <div v-if="announcedRally" class="rally-toast" role="status">
      <RotateCcw :size="18" />
      <div>
        <strong>新回合已完成</strong
        ><span>第 {{ announcedRally.set_number }} 局 · #{{ announcedRally.display_ordinal }}</span>
      </div>
      <NuxtLink :to="`/matches/${matchId}/replay/${announcedRally.id}`">查看</NuxtLink>
      <button type="button" aria-label="關閉通知" @click="announcedRally = null">
        <X :size="16" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.live-board {
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 1px;
  overflow: hidden;
}
.score-ribbon {
  --home: #1f7bff;
  --away: #ff4a3d;
  min-height: 104px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: stretch;
  overflow: hidden;
  background: #0b111b;
  color: #fff;
}
.team {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 24px;
  padding: 0 26px;
  background: linear-gradient(90deg, #1f7bff59, transparent);
}
.team.away {
  order: 3;
  flex-direction: row-reverse;
  background: linear-gradient(270deg, #ff4a3d59, transparent);
}
.team span {
  overflow: hidden;
  font-size: clamp(1.1rem, 2.2vw, 1.7rem);
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.team b {
  font-size: clamp(3.4rem, 7vw, 5.4rem);
  font-variant-numeric: tabular-nums;
  line-height: 0.9;
}
.score-ribbon__sets {
  order: 2;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 8px;
}
.score-ribbon__sets strong {
  padding: 3px 12px;
  border-radius: 4px;
  background: #ffffff24;
  font-size: 0.82rem;
}
.score-ribbon__sets strong.live {
  background: #e5202e;
}
.score-ribbon__sets ol {
  display: flex;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.score-ribbon__sets li {
  padding: 4px 10px;
  border-bottom: 3px solid #ffffff3d;
  color: #c6d0dc;
  font-size: 0.95rem;
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  text-align: center;
}
.score-ribbon__sets li.home {
  border-color: var(--home);
}
.score-ribbon__sets li.away {
  border-color: var(--away);
}
.score-ribbon__sets li.current {
  background: #ffffff1f;
  color: #fff;
}
.score-ribbon__sets small {
  display: block;
  font-size: 0.72rem;
  font-weight: 500;
}
.live-stage {
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(230px, 24vw, 330px);
}
.live-video {
  position: relative;
  min-width: 0;
  overflow: hidden;
  background: #070b12;
}
.live-video {
  --feed-fit: contain;
}
.live-video :deep(video) {
  object-fit: contain;
}
.live-video :deep(.live p) {
  font-size: 1.2rem;
}
.live-video__label,
.live-video__director {
  position: absolute;
  bottom: 16px;
  margin: 0;
  border-radius: 8px;
  font-size: 0.95rem;
  font-weight: 650;
}
.live-video__label {
  left: 16px;
  padding: 10px 16px;
  background: #070b12d9;
  color: #fff;
}
.live-video__director {
  right: 16px;
  min-height: 48px;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 0 18px;
  background: #ffd60a;
  color: #070b12;
  text-decoration: none;
}
.live-video__director:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 2px;
}
.live-feed {
  min-height: 0;
  display: grid;
  grid-template-rows: 48px minmax(0, 1fr);
  overflow: hidden;
  background: #fff;
  border-left: 1px solid #e2e6ea;
}
.live-feed__header {
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
  border-bottom: 1px solid #e8ebef;
}
.live-feed__header strong {
  font-size: 0.86rem;
}
.live-feed__header a {
  color: #0a66d8;
  font-size: 0.72rem;
  font-weight: 700;
  text-decoration: none;
}
.live-feed ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.live-feed__scroll {
  height: 100%;
  min-height: 0;
}
.live-feed li + li {
  border-top: 1px solid #edf0f2;
}
.live-feed li a {
  min-height: 62px;
  display: grid;
  grid-template-columns: 72px 1fr 8px;
  align-items: center;
  gap: 9px;
  padding: 7px 14px;
  color: inherit;
  text-decoration: none;
}
.live-feed li a:active {
  background: #f2f6fb;
}
.live-feed li span {
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.live-feed li b {
  font-size: 1.12rem;
  font-variant-numeric: tabular-nums;
}
.live-feed li small {
  color: #828995;
  font-size: 0.62rem;
}
.live-feed li strong {
  overflow: hidden;
  font-size: 0.76rem;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.live-feed li i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2b74d6;
}
.live-feed li i[class*='processing'],
.live-feed li i[class*='queued'],
.live-feed li i[class*='clipping'] {
  background: #e0a126;
}
.live-feed li i[class*='failed'] {
  background: #d13b46;
}
.live-feed__scroll p {
  padding: 20px;
  color: #858c96;
  font-size: 0.76rem;
  text-align: center;
}
.live-board__loading {
  height: 100%;
  min-height: 0;
  grid-row: 1 / -1;
  border-radius: 18px;
  background: linear-gradient(100deg, #eef1f4 20%, #e2e6ea 40%, #eef1f4 60%);
  background-size: 200% 100%;
  animation: shimmer 1.2s linear infinite;
}
.live-board__state {
  height: 100%;
  min-height: 0;
  grid-row: 1 / -1;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  border-radius: 18px;
  background: #fff;
}
.live-board__state span {
  color: #747b86;
  font-size: 0.78rem;
}
.live-board__state button {
  min-height: 38px;
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: #e8edf4;
  font-weight: 700;
}
.rally-toast {
  position: fixed;
  right: max(18px, env(safe-area-inset-right));
  bottom: calc(82px + env(safe-area-inset-bottom));
  z-index: 50;
  min-width: 290px;
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border-radius: 14px;
  background: rgba(26, 30, 37, 0.94);
  color: #fff;
  box-shadow: 0 16px 42px #11182745;
  backdrop-filter: blur(18px);
}
.rally-toast div {
  display: grid;
  gap: 1px;
}
.rally-toast strong {
  font-size: 0.78rem;
}
.rally-toast span {
  color: #b7bec8;
  font-size: 0.67rem;
}
.rally-toast a {
  color: #79b6ff;
  font-size: 0.74rem;
  font-weight: 750;
  text-decoration: none;
}
.rally-toast button {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #bec5ce;
}
@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}
@media (max-width: 820px) {
  .score-ribbon {
    min-height: 92px;
    grid-template-columns: 1fr 76px 1fr;
  }
  .score-ribbon__team {
    gap: 12px;
    padding: 10px 14px;
  }
  .live-stage {
    min-height: 0;
    grid-template-columns: 1fr;
  }
  .live-video {
    aspect-ratio: 16/9;
  }
  .live-feed {
    min-height: 180px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .live-board__loading {
    animation: none;
  }
}
</style>

<style scoped>
.live-board {
  gap: 1px;
  background: #dce1e6;
}
.score-ribbon {
  min-height: clamp(78px, 13dvh, 106px);
  border-radius: 0;
  box-shadow: none;
}
.live-stage {
  gap: 1px;
}
.live-video {
  border-radius: 0;
  box-shadow: none;
}
.live-feed {
  border-radius: 0;
  box-shadow: none;
}
.live-feed li a {
  grid-template-columns: minmax(92px, 1fr) minmax(70px, 0.72fr) 8px;
}
.live-feed li b {
  font-size: 0.74rem;
}
.live-feed__result {
  display: grid !important;
  justify-items: end;
  gap: 2px !important;
}
.live-feed__result strong {
  font-size: 0.72rem;
}
.live-feed__result small {
  font-size: 0.58rem;
}
.live-board__loading,
.live-board__state {
  border-radius: 0;
}
</style>
