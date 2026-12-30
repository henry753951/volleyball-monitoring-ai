<script setup lang="ts">
import { Check, Ellipsis } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { createCoreDomainClient, createGraphQLTransport } from '~/lib/app/coreDomain'
import {
  createCoachDomainClient,
  type CoachMatchState,
  type CoachRally,
  type RallyPoint,
} from '~/lib/coach/coachDomain'

/**
 * What a person knows better, where the rally is listed: who got the point, that the teams changed
 * sides before it, or that the set was over with it. The scores follow by themselves.
 */
const props = defineProps<{ match: CoachMatchState['match']; rally: CoachRally }>()
const open = ref(false)
const busy = ref<string | null>(null)
const name = computed(() => `第 ${props.rally.display_ordinal} 球`)
const sides = computed(() =>
  (['left', 'right'] as const).map(side => {
    const id = props.rally.submission[`${side}_team_id`]
    const team = props.match.teams.find(item => item.id === id)
    return { side, id, name: team?.shortName || team?.name || '—' }
  }),
)
/** The set that a person or the system has ended with this rally. */
const ended = computed(
  () => props.match.sets.find(set => set.winning_rally_id === props.rally.id) ?? null,
)
const transport = createGraphQLTransport('/graphql')
const core = createCoreDomainClient(transport)
const coach = createCoachDomainClient(transport)
async function save(key: string, action: () => Promise<unknown>, done: string) {
  if (busy.value) return
  busy.value = key
  try {
    await action()
    open.value = false
    toast.success(done)
  } catch (cause) {
    console.warn('[rally]', cause)
    toast.error(
      cause instanceof Error && /\p{Script=Han}/u.test(cause.message)
        ? cause.message
        : '沒有改成功，請再試一次',
    )
  } finally {
    busy.value = null
  }
}
const give = (point: RallyPoint, done: string) =>
  save(point, () => coach.setRallyPoint(props.rally.id, point), done)
function turn() {
  const [left, right] = sides.value
  return save(
    'turn',
    () =>
      core.swapCourtSides({
        setId: props.rally.set_id,
        effectiveFromRallyId: props.rally.id,
        effectiveFromRallyOrdinal: props.rally.ordinal,
        expectedLeftTeamId: left!.id,
        expectedRightTeamId: right!.id,
      }),
    `${name.value}起左右對調了`,
  )
}
async function endSet(side: 'left' | 'right') {
  const team = sides.value.find(item => item.side === side)!
  await save(
    `set-${side}`,
    async () => {
      // Whoever wins the last point wins the set.
      if (props.rally.scoring_team_id !== team.id) await coach.setRallyPoint(props.rally.id, side)
      await core.startNextSet({
        matchId: props.match.id,
        winningTeamId: team.id,
        effectiveFromRallyId: props.rally.id,
      })
    },
    `這局 ${team.name} 贏，下一球起是新的一局`,
  )
}
const reopen = () =>
  save(
    'reopen',
    () => core.reopenLastSet({ matchId: props.match.id, setId: ended.value!.id }),
    '這局還沒結束',
  )
</script>

<template>
  <UiPopover v-model:open="open" side="right" align="start" :aria-label="`修正${name}`">
    <template #trigger
      ><button type="button" class="menu-open" :aria-label="`修正${name}`" title="改得分、換場、局">
        <Ellipsis :size="17" aria-hidden="true" /></button
    ></template>
    <div class="menu" data-own-enter>
      <p>{{ name }}誰得分</p>
      <UiRow
        v-for="team in sides"
        :key="team.side"
        button
        :title="team.name"
        :disabled="busy !== null"
        @click="give(team.side, `${name}改成 ${team.name} 得分`)"
        ><template #trail
          ><Check v-if="rally.scoring_team_id === team.id" :size="16" aria-label="目前" /></template
      ></UiRow>
      <UiRow
        button
        title="沒有人得分"
        :disabled="busy !== null"
        @click="give('none', `${name}不算分`)"
      />
      <p>場地和局</p>
      <UiRow button title="這球起左右對調" :disabled="busy !== null" @click="turn" />
      <UiRow
        v-if="ended"
        button
        title="這局其實還沒結束"
        :disabled="busy !== null"
        @click="reopen"
      />
      <template v-else>
        <UiRow
          v-for="team in sides"
          :key="`set-${team.side}`"
          button
          :title="`到這球結束，${team.name} 贏這局`"
          :disabled="busy !== null"
          @click="endSet(team.side)"
        />
      </template>
    </div>
  </UiPopover>
</template>

<style scoped>
.menu-open {
  width: 30px;
  min-height: var(--tap);
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
}
.menu-open:hover,
.menu-open[data-state='open'] {
  color: var(--text);
}
.menu-open:focus-visible {
  outline-offset: -2px;
}
.menu {
  width: 260px;
  display: grid;
}
p {
  margin: 0;
  padding: 10px 12px 4px;
  color: var(--text-2);
  font-size: var(--text-xs);
}
</style>
