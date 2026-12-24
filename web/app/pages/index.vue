<script setup lang="ts">
import { MonitorPlay } from 'lucide-vue-next'
import { coachMatchStatus } from '~/utils/coachMatchStatus'
import { listedMatchSets } from '~/utils/stagePresentation'

definePageMeta({ layout: 'coach' })

const route = useRoute()
const viewerState = useViewerState()
const matchState = useMatches()
const authUnavailable = computed(
  () => route.query.auth === 'unavailable' || Boolean(viewerState.error.value),
)
const authRequired = computed(
  () => route.query.auth === 'required' || (viewerState.checked.value && !viewerState.viewer.value),
)

const cards = computed(() =>
  matchState.matches.value.map(match => {
    const sets = listedMatchSets(match).filter(set => set.home + set.away > 0)
    const [home, away] = match.teams
    const won = (side: 'home' | 'away') => sets.filter(set => set.winner === side).length
    return {
      id: match.id,
      title: match.title,
      status: coachMatchStatus(match),
      place: [
        match.venue,
        match.scheduledAt
          ? new Intl.DateTimeFormat('zh-TW', {
              day: 'numeric',
              hour: '2-digit',
              hour12: false,
              minute: '2-digit',
              month: 'numeric',
            }).format(new Date(match.scheduledAt))
          : '',
      ]
        .filter(Boolean)
        .join('　'),
      sets,
      sides: [
        { key: 'home' as const, name: home?.name ?? '主隊', won: won('home') },
        { key: 'away' as const, name: away?.name ?? '客隊', won: won('away') },
      ],
    }
  }),
)
/** The match that is running leads the page, otherwise the latest one with a score. */
const lead = computed(
  () =>
    cards.value.find(card => card.status.kind === 'live') ??
    cards.value.find(card => card.sets.length) ??
    cards.value[0] ??
    null,
)
const others = computed(() => cards.value.filter(card => card.id !== lead.value?.id))

onMounted(async () => {
  await viewerState.refresh()
  if (viewerState.viewer.value) await matchState.refresh()
})
</script>

<template>
  <section class="home">
    <h1 class="visually-hidden">場次</h1>
    <div v-if="authUnavailable" class="notice" role="alert">
      <p>連線失敗。{{ viewerState.error.value?.message || '暫時無法取得場次。' }}</p>
      <button type="button" @click="viewerState.refresh">重試</button>
    </div>
    <div v-else-if="authRequired" class="notice" role="status">
      <p>請先登入以查看場次。</p>
      <NuxtLink to="/login">登入</NuxtLink>
    </div>
    <div
      v-else-if="viewerState.pending.value || matchState.pending.value"
      class="lead lead--loading"
      aria-busy="true"
    />
    <div v-else-if="matchState.error.value" class="notice" role="alert">
      <p>場次載入失敗。{{ matchState.error.value.message }}</p>
      <button type="button" @click="matchState.refresh">重試</button>
    </div>
    <p v-else-if="!lead" class="notice">還沒有場次。到控制台建立第一場。</p>
    <template v-else>
      <article class="lead">
        <NuxtLink :to="`/matches/${lead.id}/live`" class="lead__court" :aria-label="lead.title">
          <div v-for="side in lead.sides" :key="side.key" class="lead__side" :class="side.key">
            <strong>{{ side.name }}</strong
            ><b>{{ side.won }}</b>
          </div>
          <ol v-if="lead.sets.length">
            <li v-for="set in lead.sets" :key="set.number">
              <span :class="{ won: set.winner === 'home' }">{{ set.home }}</span
              ><i>{{ set.number }}</i
              ><span :class="{ won: set.winner === 'away' }">{{ set.away }}</span>
            </li>
          </ol>
        </NuxtLink>
        <footer>
          <span class="status" :class="lead.status.kind">{{ lead.status.label }}</span>
          <div>
            <strong>{{ lead.title }}</strong
            ><small v-if="lead.place">{{ lead.place }}</small>
          </div>
          <NuxtLink :to="`/matches/${lead.id}/live`">看比賽</NuxtLink>
          <NuxtLink :to="`/director/${lead.id}`" class="primary"
            ><MonitorPlay :size="19" />導播台</NuxtLink
          >
        </footer>
      </article>

      <ol class="matches">
        <li v-for="card in others" :key="card.id">
          <NuxtLink :to="`/matches/${card.id}/live`" class="match">
            <div class="match__title">
              <strong>{{ card.title }}</strong>
              <small
                ><span class="status" :class="card.status.kind">{{ card.status.label }}</span
                >{{ card.place }}</small
              >
            </div>
            <table :aria-label="`${card.title} 比分`">
              <tbody>
                <tr v-for="side in card.sides" :key="side.key">
                  <th scope="row">{{ side.name }}</th>
                  <td class="won">{{ side.won }}</td>
                  <td
                    v-for="set in card.sets"
                    :key="set.number"
                    :class="{ taken: set.winner === side.key }"
                  >
                    {{ set[side.key] }}
                  </td>
                </tr>
              </tbody>
            </table>
          </NuxtLink>
          <NuxtLink
            :to="`/director/${card.id}`"
            class="match__director"
            :aria-label="`${card.title}：開啟導播台`"
            ><MonitorPlay :size="20"
          /></NuxtLink>
        </li>
      </ol>
    </template>
  </section>
</template>

<style scoped>
.home a {
  color: inherit;
  text-decoration: none;
}
.home a:focus-visible,
.home button:focus-visible {
  outline: 3px solid var(--ink) !important;
  outline-offset: 2px;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.notice {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 40px 0;
  font-size: 1.05rem;
}
.notice p {
  margin: 0;
}
.notice button,
.notice a {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  padding: 0 20px;
  border: 0;
  border-radius: 4px;
  background: var(--ink);
  color: var(--chalk);
  font: inherit;
  font-weight: 700;
}
.lead {
  overflow: hidden;
  border-radius: 10px;
  background: var(--ink);
  color: var(--chalk);
}
.lead--loading {
  height: 340px;
  background: var(--shade);
}
/* Home left, away right, the sets between them. */
.lead__court {
  position: relative;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0 40px;
  padding: 40px 34px 34px;
  background:
    radial-gradient(60% 130% at 0 0, color-mix(in srgb, var(--home) 26%, transparent), transparent),
    radial-gradient(
      60% 130% at 100% 0,
      color-mix(in srgb, var(--away) 24%, transparent),
      transparent
    );
}
.lead__side {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding-bottom: 14px;
  border-bottom: 3px solid var(--home);
}
.lead__side.away {
  order: 3;
  flex-direction: row-reverse;
  border-color: var(--away);
}
.lead__side strong {
  min-width: 0;
  overflow: hidden;
  font-family: var(--figures);
  font-size: clamp(1.4rem, 3.4vw, 2.6rem);
  font-weight: 680;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lead__side b {
  font-family: var(--figures);
  font-size: clamp(2.8rem, 6.4vw, 4.8rem);
  font-stretch: 94%;
  font-weight: 700;
  line-height: 1;
}
.lead__court ol {
  order: 2;
  display: grid;
  gap: 9px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.lead__court li {
  display: grid;
  grid-template-columns: 34px 30px 34px;
  align-items: center;
  color: var(--mist);
  font-family: var(--figures);
  font-size: 1.15rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.lead__court li span:first-child {
  text-align: right;
}
.lead__court li .won {
  color: var(--chalk);
  font-weight: 720;
}
.lead__court li i {
  font-size: 0.78rem;
  font-style: normal;
  text-align: center;
}
.lead footer {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px 14px 34px;
  border-top: 1px solid var(--edge);
}
.lead footer div {
  min-width: 0;
  flex: 1;
  display: grid;
  gap: 2px;
}
.lead footer strong {
  overflow: hidden;
  font-size: 1rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lead footer small {
  color: var(--mist);
  font-size: 0.88rem;
}
.lead footer a {
  min-height: 48px;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 0 20px;
  border-radius: 4px;
  background: #ffffff1a;
  font-size: 1rem;
  font-weight: 700;
  white-space: nowrap;
}
.lead footer .primary {
  background: var(--chalk);
  color: var(--ink);
}
.status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-right: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.status.live::before {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--onair);
  content: '';
}
.matches {
  margin: 18px 0 0;
  padding: 0;
  list-style: none;
}
.matches li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 56px;
  border-bottom: 1px solid var(--rule);
}
.match {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, 0.8fr);
  align-items: center;
  gap: 28px;
  padding: 16px 6px;
}
.matches li:hover {
  background: var(--shade);
}
.match__title {
  min-width: 0;
  display: grid;
  gap: 5px;
}
.match__title strong {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 1.08rem;
  line-height: 1.35;
}
.match__title small {
  overflow: hidden;
  color: var(--slate);
  font-size: 0.9rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.match table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
  table-layout: fixed;
}
.match th {
  overflow: hidden;
  padding: 2px 8px 2px 0;
  font-size: 1rem;
  font-weight: 700;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.match td {
  width: 38px;
  padding: 2px 0;
  color: var(--slate);
  font-family: var(--figures);
  font-size: 1rem;
  text-align: right;
}
.match td.taken {
  color: var(--ink);
  font-weight: 800;
}
.match td.won {
  width: 34px;
  color: var(--ink);
  font-size: 1.2rem;
  font-weight: 760;
}
.match__director {
  display: grid;
  place-items: center;
}
.match__director:hover {
  background: var(--ink);
  color: var(--chalk) !important;
}
@media (max-width: 760px) {
  .lead__court {
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    padding: 22px 18px;
  }
  .lead__court ol {
    order: 4;
    grid-column: 1 / -1;
    display: flex;
    justify-content: center;
    gap: 22px;
  }
  .lead footer {
    flex-wrap: wrap;
  }
  .lead footer div {
    flex-basis: 60%;
  }
  .match {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}
</style>
