<script setup lang="ts">
import { CircleAlert, MonitorPlay } from 'lucide-vue-next'
import { coachMatchStatus } from '~/utils/coachMatchStatus'
import { listedMatchSets } from '~/utils/stagePresentation'

definePageMeta({ layout: 'coach' })

const route = useRoute()
const viewerState = useViewerState()
const matchState = useMatches()
const authRequired = computed(() => route.query.auth === 'required')
const authUnavailable = computed(
  () => route.query.auth === 'unavailable' || Boolean(viewerState.error.value),
)

const cards = computed(() =>
  matchState.matches.value.map(match => {
    const sets = listedMatchSets(match)
    const [home, away] = match.teams
    const won = (side: 'home' | 'away') => sets.filter(set => set.winner === side).length
    return {
      id: match.id,
      title: match.title,
      status: coachMatchStatus(match),
      place:
        match.venue ||
        (match.scheduledAt
          ? new Intl.DateTimeFormat('zh-TW', {
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              month: 'numeric',
            }).format(new Date(match.scheduledAt))
          : ''),
      sets: sets.filter(set => set.home + set.away > 0),
      sides: [
        { key: 'home', name: home?.name ?? '主隊', won: won('home') },
        { key: 'away', name: away?.name ?? '客隊', won: won('away') },
      ],
    }
  }),
)
/** A running match always leads the page. */
const ordered = computed(() =>
  cards.value.toSorted(
    (left, right) => Number(right.status.kind === 'live') - Number(left.status.kind === 'live'),
  ),
)

onMounted(async () => {
  await viewerState.refresh()
  if (viewerState.viewer.value) await matchState.refresh()
})
</script>

<template>
  <section class="match-browser" aria-labelledby="match-browser-title">
    <div class="match-browser__heading">
      <div>
        <h1 id="match-browser-title">場次</h1>
      </div>
      <span class="match-browser__count">{{ matchState.matches.value.length }} 場</span>
    </div>

    <div v-if="authUnavailable" class="state-panel state-panel--error" role="alert">
      <CircleAlert :size="20" />
      <div>
        <strong>連線失敗</strong>
        <p>
          {{ viewerState.error.value?.message || '暫時無法取得場次。' }}
        </p>
      </div>
      <button type="button" @click="viewerState.refresh">重試</button>
    </div>
    <div
      v-else-if="authRequired || (viewerState.checked.value && !viewerState.viewer.value)"
      class="state-panel"
      role="status"
    >
      請先登入以查看場次。
    </div>
    <div
      v-else-if="viewerState.pending.value || matchState.pending.value"
      class="match-list"
      aria-busy="true"
    >
      <div v-for="n in 3" :key="n" class="match-row match-row--skeleton" />
    </div>
    <div v-else-if="matchState.error.value" class="state-panel state-panel--error" role="alert">
      <CircleAlert :size="20" />
      <div>
        <strong>場次載入失敗</strong>
        <p>{{ matchState.error.value.message }}</p>
      </div>
      <button type="button" @click="matchState.refresh">重試</button>
    </div>
    <div v-else-if="!matchState.matches.value.length" class="state-panel">
      <p>目前沒有場次。</p>
    </div>
    <ol v-else class="match-grid">
      <li v-for="(card, index) in ordered" :key="card.id" :class="{ lead: index === 0 }">
        <NuxtLink :to="`/matches/${card.id}/live`" class="match-card">
          <header>
            <span :class="{ live: card.status.kind === 'live' }">{{ card.status.label }}</span>
            <strong>{{ card.title }}</strong>
            <small v-if="card.place">{{ card.place }}</small>
          </header>
          <div
            v-for="side in card.sides"
            :key="side.key"
            class="match-card__team"
            :class="side.key"
          >
            <span>{{ side.name }}</span>
            <i
              v-for="set in card.sets"
              :key="set.number"
              :class="{ won: set.winner === side.key }"
              >{{ side.key === 'home' ? set.home : set.away }}</i
            >
            <b>{{ side.won }}</b>
          </div>
        </NuxtLink>
        <NuxtLink
          :to="`/director/${card.id}`"
          class="match-card__director"
          :aria-label="`${card.title}：開啟導播台`"
          ><MonitorPlay :size="18" />導播台</NuxtLink
        >
      </li>
    </ol>
  </section>
</template>

<style scoped>
.match-browser {
  --home: #1f7bff;
  --away: #ff4a3d;
}
.match-browser__heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 6px 2px 18px;
}
.match-browser__heading h1 {
  margin: 0;
  font-size: 1.9rem;
  letter-spacing: -0.02em;
}
.match-browser__count {
  color: #56616f;
  font-size: 0.9rem;
}
.match-list,
.match-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
  margin: 0;
  padding: 0 0 20px;
  list-style: none;
}
.match-grid li {
  position: relative;
}
.match-grid .lead {
  grid-column: 1 / -1;
}
.match-card {
  height: 100%;
  display: grid;
  align-content: space-between;
  gap: 4px;
  padding: 18px 20px 72px;
  border-radius: 12px;
  background: #0b111b;
  color: #fff;
  text-decoration: none;
  transition: background 140ms ease-out;
}
.match-card:hover {
  background: #172131;
}
.match-card:focus-visible,
.match-card__director:focus-visible {
  outline: 3px solid #0670df;
  outline-offset: 3px;
}
.match-card header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 4px 10px;
  margin-bottom: 14px;
}
.match-card header span {
  padding: 2px 9px;
  border-radius: 4px;
  background: #ffffff24;
  font-size: 0.78rem;
  font-weight: 650;
}
.match-card header .live {
  background: #e5202e;
}
.match-card header strong {
  overflow: hidden;
  font-size: 0.98rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.match-card header small {
  grid-column: 1 / -1;
  color: #aeb9c7;
  font-size: 0.82rem;
}
.match-card__team {
  display: flex;
  align-items: center;
  gap: 6px;
  border-left: 6px solid var(--home);
  font-variant-numeric: tabular-nums;
}
.match-card__team.away {
  border-color: var(--away);
}
.match-card__team span {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  padding: 5px 12px;
  font-size: 1.35rem;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.match-card__team i {
  width: 34px;
  color: #8f9baa;
  font-size: 1rem;
  font-style: normal;
  text-align: center;
}
.match-card__team i.won {
  color: #fff;
  font-weight: 700;
}
.match-card__team b {
  width: 44px;
  color: #ffd60a;
  font-size: 1.7rem;
  text-align: center;
}
.lead .match-card {
  padding: 26px 30px 84px;
}
.lead .match-card__team span {
  font-size: clamp(2.2rem, 5vw, 3.6rem);
  line-height: 1.1;
}
.lead .match-card__team i {
  width: 56px;
  font-size: 1.5rem;
}
.lead .match-card__team b {
  width: 76px;
  font-size: clamp(2.6rem, 5vw, 3.8rem);
  line-height: 1;
}
.match-card__director {
  position: absolute;
  right: 16px;
  bottom: 14px;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px;
  border-radius: 8px;
  background: #ffffff1f;
  color: #fff;
  font-size: 0.92rem;
  font-weight: 650;
  text-decoration: none;
}
.lead .match-card__director {
  background: #ffd60a;
  color: #070b12;
}
.match-row--skeleton {
  height: 190px;
  border-radius: 12px;
  background: #dde3ea;
  animation: pulse 1.1s ease-in-out infinite alternate;
}
.state-panel {
  min-height: 108px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 20px;
  border-radius: 12px;
  background: #fff;
  color: #56616f;
}
.state-panel--error {
  justify-content: flex-start;
  color: #a3262e;
}
.state-panel p {
  margin: 2px 0 0;
}
.state-panel button {
  min-height: 44px;
  margin-left: auto;
  padding: 0 14px;
  border: 0;
  border-radius: 8px;
  background: #e9eef5;
  color: #17202b;
  font-weight: 700;
}
@keyframes pulse {
  to {
    opacity: 0.55;
  }
}
@media (prefers-reduced-motion: reduce) {
  .match-card {
    transition: none;
  }
  .match-row--skeleton {
    animation: none;
  }
}
</style>
