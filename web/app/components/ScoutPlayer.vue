<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { scoutingBreakdown } from '~/utils/scouting'
import { scoutRoster, fraction } from '~/utils/scoutDisplay'
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  playerId: string
  teamId: string
  setNumber: number | null
}>()
const { rows, error, loading } = useScouting(
  () => props.match,
  () => props.analytics,
)
const own = computed(() =>
  rows.value.filter(
    r => r.teamId === props.teamId && (props.setNumber === null || r.setNumber === props.setNumber),
  ),
)
const sections = computed(() => {
  const { player } = scoutRoster(props.analytics)
  const link = (k: string) => ({
    path: '/matches/' + props.match.id + '/stats',
    query: {
      report: 'scouting',
      team: props.teamId,
      [k]: props.playerId,
      ...(props.setNumber ? { set: String(props.setNumber) } : {}),
    },
  })
  return (
    [
      ['receiverId', '接發', 'setterId', '由 '],
      ['setterId', '舉球', 'targetId', '傳給'],
      ['targetId', '傳球對象', 'setterId', '來自'],
      ['attackerId', '攻擊', 'result', ''],
    ] as const
  ).map(([actor, label, key, verb]) => {
    const all = own.value.filter(r => r[actor] === props.playerId)
    const dist = scoutingBreakdown(all, key),
      top = dist.values[0]
    const note = top
      ? verb +
        (key === 'result' ? top.value : player(top.value)) +
        (key === 'setterId' && actor === 'receiverId' ? ' 舉球' : '') +
        ' · ' +
        top.count +
        '/' +
        dist.known +
        ' (' +
        fraction(top.ratio) +
        ')'
      : null
    const scope = key === 'result' ? '結果' : key === 'setterId' ? '舉球者' : '傳球對象'
    const known = dist.known < all.length ? scope + '已知 ' + dist.known + ' / ' + all.length : null
    return { label, total: all.length, note, known, link: link(actor) }
  })
})
</script>
<template>
  <section class="scout-player">
    <div>
      <strong>接發後第一波</strong>
      <details>
        <summary>背號怎麼配對？</summary>
        <p>
          同一段追蹤會從多個畫面讀取球衣號碼，再依隊伍與名單比對。人工指定優先，部分發球也會參考輪轉順序。看不清或有衝突的球員可到「還不知道是誰」核對。
        </p>
        <p>以下含系統推測。點數字看每一球，比例只計能辨認下一位球員或單次結果的紀錄。</p>
      </details>
    </div>
    <p v-if="error">情蒐資料暫時讀不到</p>
    <div v-else-if="!loading" class="links">
      <NuxtLink v-for="s in sections" :key="s.label" :to="s.link">
        {{ s.label }} <b>{{ s.total }}</b
        ><small v-if="s.note">{{ s.note }}</small
        ><small v-if="s.known">{{ s.known }}</small>
      </NuxtLink>
    </div>
  </section>
</template>
<style scoped>
.scout-player {
  margin: 12px 0 16px;
  font-size: var(--text-sm);
  border-bottom: 1px solid var(--line);
  padding-bottom: 12px;
}
.scout-player > div:first-child {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
strong {
  white-space: nowrap;
}
summary {
  cursor: pointer;
  text-align: right;
}
p,
summary,
small {
  color: var(--text-2);
  line-height: 1.55;
}
.links {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
  gap: 8px;
  margin-top: 8px;
}
.links a {
  padding: 8px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--line);
  color: var(--text);
  text-decoration: none;
  overflow-wrap: anywhere;
}
.links a:hover {
  border-color: var(--text-2);
}
b {
  font-size: var(--text-md);
  margin-left: 4px;
}
small {
  display: block;
  font-size: var(--text-xs);
}
</style>
