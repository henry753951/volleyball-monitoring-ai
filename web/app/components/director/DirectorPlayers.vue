<script setup lang="ts">
import { ChartScatter, Play, Route, UserRound } from 'lucide-vue-next'
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageScene } from '~/lib/stageLink'
import { ENOUGH_BALLS, isIn, sceneSpots } from '~/utils/courtZones'
import { cueWord } from '~/utils/cueWord'
import { MOMENT_LABELS, reelSeconds, stageReel, type StageMoment } from '~/utils/stageHighlights'
import { stagePlayer, stageTeams } from '~/utils/stagePresentation'

/**
 * One team at a time, best scorers first. A player opens in place: the whole reel, every clip of it
 * and what else can be shown of them.
 */
const props = defineProps<{
  desk: DirectorDesk
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  moments: readonly StageMoment[]
}>()
const { link, cueState, pick, setColor } = props.desk
const colors = computed(() => kitsOf(props.match.id, link.cue.value.colors))
const SIDES = ['home', 'away'] as const
const side = useState<string>('desk-players-side', () => 'home')
const teams = computed(() => stageTeams(props.match))
const tabs = computed(() => SIDES.map(value => ({ value, label: teams.value?.[value].name ?? '' })))
const squad = computed(() => {
  if (!teams.value) return []
  const own = side.value === 'away' ? 'away' : 'home'
  const team = teams.value[own]
  return props.analytics.players
    .filter(player => player.team_id === team.id)
    .flatMap(player => stagePlayer(props.analytics, player.roster_entry_id) ?? [])
    .map(player => {
      const reel = {
        kind: 'reel',
        reel: 'best',
        setNumber: null,
        rosterEntryId: player.id,
      } as const
      const zones = {
        kind: 'zones',
        side: own,
        rosterEntryId: player.id,
        show: 'attack',
      } as const
      const clips = stageReel(props.moments, reel)
      const spots = sceneSpots(props.analytics, teams.value!, zones).filter(isIn).length
      const boards: { label: string; icon: typeof Play; scene: StageScene }[] = [
        { label: '介紹', icon: UserRound, scene: { kind: 'player', rosterEntryId: player.id } },
        ...(spots >= ENOUGH_BALLS ? [{ label: '落點', icon: ChartScatter, scene: zones }] : []),
        ...(player.spikes + player.serves > 2
          ? [
              {
                label: '球路',
                icon: Route,
                scene: {
                  kind: 'routes',
                  side: own,
                  rosterEntryId: player.id,
                  show: 'all',
                } as const,
              },
            ]
          : []),
      ]
      const words = player.name.trim().split(/\s+/)
      return {
        player,
        family: words.at(-1) ?? '',
        given: words.slice(0, -1).join(' '),
        reel,
        clips: clips.map(moment => ({
          moment,
          scene: { kind: 'rally', rallyId: moment.rallyId } as const,
        })),
        seconds: reelSeconds(clips),
        boards,
      }
    })
    .toSorted(
      (left, right) =>
        right.clips.length - left.clips.length || right.player.total - left.player.total,
    )
})
const players = computed(() => squad.value.filter(item => item.player.total))
const quiet = computed(() => squad.value.length - players.value.length)
type Item = (typeof squad.value)[number]

const open = useState<string | null>('desk-player', () => null)
const scenesOf = (item: Item) => [
  ...(item.clips.length ? [item.reel] : []),
  ...item.boards.map(board => board.scene),
]
/** What is next or on air of a player, seen on the closed line too. */
function mark(item: Item) {
  const states = scenesOf(item).map(scene => cueState(scene))
  if (states.some(state => state.air)) return { word: '播出中', kind: 'air' }
  if (states.some(state => state.next)) return { word: '下一個', kind: 'next' }
  return null
}
function recolor(input: HTMLInputElement) {
  setColor(side.value as 'home' | 'away', input.value)
  // The keys belong to the desk again.
  input.blur()
}
</script>

<template>
  <div class="players" :style="{ '--kit': colors[side === 'away' ? 'away' : 'home'] }">
    <div class="players__team">
      <UiTabs v-model="side" as="filter" fill :options="tabs" aria-label="哪一隊" />
      <label title="改隊色"
        ><input
          type="color"
          :value="colors[side === 'away' ? 'away' : 'home']"
          aria-label="改隊色"
          @change="recolor($event.target as HTMLInputElement)"
      /></label>
    </div>
    <ul :key="side">
      <li
        v-for="(item, index) in players"
        :key="item.player.id"
        :class="{ open: open === item.player.id }"
        :style="{ '--i': Math.min(index, 10) }"
      >
        <button
          type="button"
          class="line"
          :aria-expanded="open === item.player.id"
          @click="open = open === item.player.id ? null : item.player.id"
        >
          <b>{{ item.player.jersey }}</b>
          <span class="name"
            ><strong :class="{ long: item.family.length > 14 }">{{ item.family }}</strong
            ><small v-if="item.given">{{ item.given }}</small></span
          >
          <template v-for="state in [mark(item)]" :key="item.player.id"
            ><i v-if="state" :class="state.kind">{{ state.word }}</i
            ><span v-else class="count" :class="{ none: !item.clips.length }"
              >{{ item.clips.length || '–' }}<small>得分</small></span
            ></template
          >
        </button>
        <div class="more" :inert="open !== item.player.id">
          <div class="more__inside">
            <button
              v-if="item.clips.length"
              type="button"
              class="reel"
              :class="cueState(item.reel)"
              @click="pick(item.reel)"
            >
              <Play :size="16" fill="currentColor" aria-hidden="true" />
              <strong>精彩回顧</strong>
              <i v-if="cueState(item.reel).next || cueState(item.reel).air">{{
                cueWord(cueState(item.reel))
              }}</i>
              <span v-else>{{ item.clips.length }} 球 · {{ item.seconds }} 秒</span>
            </button>
            <div v-if="item.clips.length" class="clips">
              <button
                v-for="clip in item.clips"
                :key="clip.moment.rallyId"
                type="button"
                :class="cueState(clip.scene)"
                @click="pick(clip.scene)"
              >
                <small>第 {{ clip.moment.setNumber }} 局</small>
                <span>{{ clip.moment.points.home }}:{{ clip.moment.points.away }}</span>
                <strong>{{ MOMENT_LABELS[clip.moment.kind] }}</strong>
              </button>
            </div>
            <div class="boards">
              <button
                v-for="board in item.boards"
                :key="board.label"
                type="button"
                :class="cueState(board.scene)"
                @click="pick(board.scene)"
              >
                <component :is="board.icon" :size="15" aria-hidden="true" />{{ board.label }}
              </button>
            </div>
          </div>
        </div>
      </li>
    </ul>
    <p v-if="quiet">另外 {{ quiet }} 位還沒有認出擊球</p>
  </div>
</template>

<style scoped>
.players__team {
  position: sticky;
  z-index: 2;
  top: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 40px;
  gap: var(--s2);
  padding: var(--s3) 0;
  background: var(--bg);
}
.players__team label {
  display: grid;
  border: 1px solid var(--line);
  border-radius: var(--r2);
  cursor: pointer;
  place-items: center;
}
input {
  width: 20px;
  height: 20px;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
input::-webkit-color-swatch-wrapper {
  padding: 0;
}
input::-webkit-color-swatch {
  border: 0;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  border-radius: var(--r2);
  animation: line-in 360ms var(--ease-out) backwards;
  animation-delay: calc(var(--i) * 24ms);
  transition: background-color var(--t-base) var(--ease-out);
}
li.open {
  background: #ffffff0d;
}
button {
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.line {
  width: 100%;
  min-height: 52px;
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s3);
  padding: 6px 8px;
  border-radius: var(--r2);
  transition: background-color var(--t-fast) var(--ease-out);
}
.line:hover {
  background: #ffffff0d;
}
.line > b {
  height: 32px;
  display: grid;
  border-radius: 6px;
  background: var(--kit);
  color: #fff;
  font-family: var(--figures);
  font-size: var(--text-md);
  place-items: center;
}
.name {
  min-width: 0;
  display: grid;
  line-height: 1.25;
}
.name strong,
.name small {
  overflow-wrap: anywhere;
}
/* The longest family names take a second line rather than lose their end. */
.name .long {
  font-size: var(--text-sm);
  line-height: 1.2;
}
.name strong {
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.name small,
.count small {
  color: var(--text-2);
  font-size: var(--text-xs);
}
.count {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.count.none {
  color: var(--text-2);
}
.line > i,
.reel i {
  padding: 1px 8px;
  border-radius: var(--r-round);
  background: var(--next);
  color: var(--ink);
  font-size: var(--text-xs);
  font-style: normal;
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.line > i.air {
  background: var(--onair);
  color: #fff;
}
/* Opens in place: the lines below move down, nothing jumps. */
.more {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 320ms var(--ease-out),
    opacity 220ms var(--ease-out);
}
.open .more {
  grid-template-rows: 1fr;
  opacity: 1;
}
.more__inside {
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s2);
  padding: 0 8px;
  overflow: hidden;
}
.open .more__inside {
  padding-bottom: 10px;
}
.reel {
  --mark: var(--text);
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-radius: var(--r2);
  background: #ffffff14;
  transition: background-color var(--t-fast) var(--ease-out);
}
.reel strong {
  white-space: nowrap;
}
.reel i,
.reel span {
  margin-left: auto;
}
.reel span {
  color: var(--text-2);
  font-size: var(--text-xs);
  white-space: nowrap;
}
.reel i {
  background: var(--mark);
}
.reel:hover {
  background: #ffffff24;
}
.clips {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.clips button {
  min-width: 0;
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0 8px;
  padding: 6px 10px;
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px var(--line);
  transition: background-color var(--t-fast) var(--ease-out);
}
.clips button:hover,
.boards button:hover {
  background: #ffffff14;
}
.clips small {
  color: var(--text-2);
  font-size: var(--text-xs);
}
.clips span {
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-xs);
  text-align: right;
}
.clips strong {
  grid-column: 1 / -1;
  font-size: var(--text-sm);
  white-space: nowrap;
}
.boards {
  display: flex;
  gap: 6px;
}
.boards button {
  min-height: 36px;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-sm);
  white-space: nowrap;
  transition: background-color var(--t-fast) var(--ease-out);
}
.more button.next {
  --mark: var(--next);
  background: color-mix(in srgb, var(--next) 24%, transparent);
  box-shadow: inset 0 0 0 1px var(--next);
}
.more button.air {
  --mark: var(--onair);
  background: color-mix(in srgb, var(--onair) 34%, transparent);
  box-shadow: inset 0 0 0 1px var(--onair);
}
.reel.air i {
  color: #fff;
}
p {
  margin: 0;
  padding: var(--s3) 8px;
  color: var(--text-2);
  font-size: var(--text-sm);
}
@keyframes line-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
@media (prefers-reduced-motion: reduce) {
  li {
    animation: none;
  }
  .more {
    transition: none;
  }
}
</style>
