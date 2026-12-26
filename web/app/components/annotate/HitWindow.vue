<script setup lang="ts">
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Trash2, Undo2, X } from 'lucide-vue-next'
import { useElementSize, useEventListener, useWindowSize } from '@vueuse/core'
import { computed, ref, useTemplateRef, watch } from 'vue'
import type { HitEditor } from '~/composables/useHitEditor'
import type { MatchRosterEntry } from '~/lib/coreDomain'
import { hitVar } from '~/utils/hitColors'
import { HIT_KINDS, isSeenAt, type HitKind } from '~/utils/markedHits'

/** Everything about one hit, beside it: what kind, who, when. Every choice is saved at once. */
const props = defineProps<{
  editor: HitEditor
  roster: readonly MatchRosterEntry[]
  teams: { left: Team; right: Team }
  /** The frame that is on screen. */
  frame: number
}>()
const emit = defineEmits<{
  /** To another hit of the rally. */
  step: [by: -1 | 1]
  /** A number that is not in the roster yet. */
  'new-number': [value: { teamId: string; jersey: string }]
}>()
type Team = { id: string; name: string; color: string; ink: string }

const { editor } = props
const { target, hit, hits, people, pointedAt } = editor
const box = useTemplateRef<HTMLElement>('box')
const size = useElementSize(box, undefined, { box: 'border-box' })
const view = useWindowSize()
const EDGE = 10
const GAP = 16
/** Above the place it is about; below it where there is no room above. */
const place = computed(() => {
  const at = target.value
  if (!at) return null
  const width = size.width.value || 480
  const height = size.height.value || 170
  const left = Math.min(Math.max(EDGE, at.x - width / 2), view.width.value - width - EDGE)
  const above = at.y - GAP - height
  const top = above >= EDGE ? above : Math.min(at.y + GAP, view.height.value - height - EDGE)
  return { left: `${left}px`, top: `${Math.max(EDGE, top)}px`, '--tip': `${at.x - left}px` }
})
const below = computed(
  () => Boolean(target.value) && parseFloat(place.value!.top) > target.value!.y,
)

const number = computed(() =>
  hit.value ? hits.value.findIndex(item => item.id === hit.value!.id) + 1 : 0,
)
/** Whoever this is about: the one who hits, or the one who was clicked. */
const person = computed(() => {
  const open = target.value
  const trackId = open?.about === 'hit' ? (hit.value?.trackId ?? null) : open ? open.trackId : null
  return people.value.find(item => item.trackId === trackId) ?? null
})
const playerId = computed(() => person.value?.player?.id ?? hit.value?.player?.id ?? null)
const at = computed(() => {
  const open = target.value
  return open?.about === 'new' ? open.frame : (hit.value?.frame ?? props.frame)
})
const seen = computed(
  () =>
    new Set(
      people.value.flatMap(item =>
        item.player && isSeenAt(item, at.value) ? [item.player.id] : [],
      ),
    ),
)
const byNumber = (left: MatchRosterEntry, right: MatchRosterEntry) =>
  Number(left.jerseyNumber) - Number(right.jerseyNumber)
/** The team of the hitter; both where nobody is known. */
const groups = computed(() => {
  const teamId = person.value?.teamId ?? hit.value?.teamId
  const { left, right } = props.teams
  const shown = teamId === left.id ? [left] : teamId === right.id ? [right] : [left, right]
  return shown.map(team => ({
    team,
    players: props.roster.filter(entry => entry.teamId === team.id).toSorted(byNumber),
  }))
})
const kind = computed(() => hit.value?.kind ?? null)
/** Clicked in the picture: which hit could have been theirs? */
const NEAR_FRAMES = 18
const nearHit = computed(() =>
  target.value?.about === 'person'
    ? (hits.value.find(item => Math.abs(item.frame - props.frame) <= NEAR_FRAMES) ?? null)
    : null,
)
const nearNumber = computed(() => hits.value.findIndex(item => item.id === nearHit.value?.id) + 1)

function chooseKind(next: HitKind) {
  const open = target.value
  if (open?.about === 'hit') void editor.setKind(next)
  else if (open?.about === 'new') void editor.add(open.frame, next, open.trackId)
  else if (open) void editor.add(props.frame, next, open.trackId)
}
const title = computed(() => {
  const open = target.value
  if (open?.about === 'new') return '在這裡新增擊球'
  if (open?.about === 'person')
    return person.value?.player ? `${person.value.player.jersey} 號` : '這是誰？'
  return `第 ${number.value} 次擊球`
})
const who = computed(() => {
  const player = person.value?.player ?? hit.value?.player
  if (player) return `${player.jersey} 號 ${player.name}`
  return person.value ? '還不知道是誰' : '還沒選是誰打的'
})
const hint = computed(() => {
  if (target.value?.about === 'person') return '選背號，其他球裡同一位也會自動標上'
  if (target.value?.about === 'new') return '選種類就會加上；也可以先點畫面上打球的人'
  return pointedAt.value === null ? '不是他？直接點畫面上打球的人' : '背號不對？選正確的背號'
})

const typed = ref('')
watch(
  () => (target.value?.about === 'hit' ? target.value.hitId : target.value?.about),
  () => (typed.value = ''),
)
function addNumber(team: Team) {
  const jersey = String(Number(typed.value))
  if (!/^\d{1,2}$/.test(typed.value.trim()) || jersey === '0') return
  const known = props.roster.find(
    entry => entry.teamId === team.id && String(Number(entry.jerseyNumber)) === jersey,
  )
  typed.value = ''
  if (known) void editor.choosePlayer(known.id)
  else emit('new-number', { teamId: team.id, jersey })
}

/* While it is open its keys come before those of the page. */
function onKey(event: KeyboardEvent) {
  if (!target.value) return
  const typing = event.target instanceof HTMLInputElement
  const done = (work: () => unknown) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    work()
  }
  if (event.key === 'Escape') return done(editor.close)
  if (typing) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')
    return done(() => editor.lastStep.value && editor.undo())
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const chosen = HIT_KINDS[Number(event.key) - 1]
  if (chosen) return done(() => chooseKind(chosen.key))
  if (target.value.about !== 'hit') return
  if (event.key === 'Delete' || event.key === 'Backspace') return done(editor.remove)
  if (event.key === 'ArrowUp') return done(() => emit('step', -1))
  if (event.key === 'ArrowDown') return done(() => emit('step', 1))
}
useEventListener('keydown', onKey, { capture: true })
</script>

<template>
  <Teleport to="body">
    <section
      v-if="target && place"
      ref="box"
      class="surface-dark hit-window"
      :class="{ below }"
      :style="place"
      role="dialog"
      :aria-label="title"
      data-hit-window
      @pointerdown.stop
    >
      <header>
        <button
          v-if="target.about === 'hit'"
          type="button"
          class="plain"
          aria-label="前一次擊球"
          :disabled="number <= 1"
          @click="emit('step', -1)"
        >
          <ChevronLeft :size="18" />
        </button>
        <b>{{ title }}</b>
        <button
          v-if="target.about === 'hit'"
          type="button"
          class="plain"
          aria-label="後一次擊球"
          :disabled="number >= hits.length"
          @click="emit('step', 1)"
        >
          <ChevronRight :size="18" />
        </button>
        <span class="space" />
        <template v-if="hit?.movable">
          <button
            type="button"
            class="plain"
            title="早一格"
            aria-label="擊球早一格"
            @click="editor.moveTo(hit.frame - 1)"
          >
            <ArrowLeft :size="16" />
          </button>
          <button
            type="button"
            class="plain"
            title="晚一格"
            aria-label="擊球晚一格"
            @click="editor.moveTo(hit.frame + 1)"
          >
            <ArrowRight :size="16" />
          </button>
          <button
            v-if="Math.abs(frame - hit.frame) > 1"
            type="button"
            class="plain word"
            @click="editor.moveTo(frame)"
          >
            移到現在畫面
          </button>
        </template>
        <button
          type="button"
          class="plain"
          :disabled="!editor.lastStep.value"
          :title="editor.lastStep.value ? `復原：${editor.lastStep.value}` : '沒有可以復原的'"
          aria-label="復原"
          @click="editor.undo"
        >
          <Undo2 :size="16" />
        </button>
        <button
          v-if="target.about === 'hit'"
          type="button"
          class="plain"
          title="刪除這次擊球"
          aria-label="刪除這次擊球"
          @click="editor.remove"
        >
          <Trash2 :size="16" />
        </button>
        <button type="button" class="plain" aria-label="關閉" @click="editor.close">
          <X :size="16" />
        </button>
      </header>

      <div class="kinds" role="group" aria-label="種類">
        <button
          v-for="(item, index) in HIT_KINDS"
          :key="item.key"
          type="button"
          :style="{ '--kind': hitVar(item.key) }"
          :aria-pressed="kind === item.key"
          :title="`按 ${index + 1}`"
          @click="chooseKind(item.key)"
        >
          {{ item.label }}
        </button>
      </div>
      <button
        v-if="target.about === 'person' && nearHit && nearHit.trackId !== target.trackId"
        type="button"
        class="his"
        @click="editor.setHitter(target.trackId, nearHit)"
      >
        第 {{ nearNumber }} 次擊球是他打的
      </button>

      <template v-if="target.about !== 'new'">
        <p class="who">
          <b>{{ who }}</b
          ><small>{{ hint }}</small>
        </p>
        <div v-for="group in groups" :key="group.team.id" class="numbers">
          <span :style="{ '--team': group.team.color }">{{ group.team.name }}</span>
          <button
            v-for="player in group.players"
            :key="player.id"
            type="button"
            :class="{ seen: seen.has(player.id) }"
            :style="{ '--team': group.team.color, '--ink': group.team.ink }"
            :aria-pressed="player.id === playerId"
            :aria-label="`${player.jerseyNumber} 號 ${player.name}`"
            :title="`${player.name}${seen.has(player.id) ? '（在畫面上）' : ''}`"
            @click="editor.choosePlayer(player.id)"
          >
            {{ player.jerseyNumber }}
          </button>
          <input
            v-model="typed"
            inputmode="numeric"
            maxlength="2"
            placeholder="其他"
            :aria-label="`${group.team.name} 其他背號`"
            title="名單裡沒有的背號，打完按 Enter"
            @keydown.enter.prevent="addNumber(group.team)"
          />
        </div>
      </template>
      <p v-else class="who">
        <small>{{ hint }}</small>
      </p>
      <i class="tip" aria-hidden="true" />
    </section>
  </Teleport>
</template>

<style scoped>
.hit-window {
  position: fixed;
  z-index: var(--z-popover);
  display: grid;
  gap: 8px;
  width: max-content;
  max-width: min(660px, calc(100vw - 20px));
  min-width: 420px;
  padding: 8px 10px 10px;
  border: 1px solid var(--edge);
  border-radius: 10px;
  background: var(--float);
  color: var(--text);
  box-shadow: var(--lift-2);
  font-size: 14px;
}
.tip {
  position: absolute;
  bottom: -6px;
  left: clamp(14px, var(--tip), calc(100% - 14px));
  width: 11px;
  height: 11px;
  border: solid var(--edge);
  border-width: 0 1px 1px 0;
  background: var(--float);
  transform: translateX(-50%) rotate(45deg);
}
.below .tip {
  top: -6px;
  bottom: auto;
  border-width: 1px 0 0 1px;
}
header {
  display: flex;
  align-items: center;
  gap: 2px;
}
header b {
  padding: 0 4px;
  font-size: 15px;
}
.space {
  flex: 1;
}
button {
  border: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}
.plain {
  display: grid;
  place-items: center;
  min-width: 32px;
  height: 32px;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
}
.plain.word {
  padding: 0 8px;
  font-size: 13px;
}
.plain:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text);
}
.plain:disabled {
  opacity: 0.3;
  cursor: default;
}
.kinds {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
}
.kinds button {
  height: 40px;
  border-radius: 6px;
  background: var(--surface-2);
  box-shadow: inset 0 -3px var(--kind);
  font-weight: 600;
}
.kinds button:hover {
  background: var(--hover);
}
.kinds button[aria-pressed='true'] {
  background: var(--kind);
  color: #0b0d10;
}
.his {
  height: 36px;
  border-radius: 6px;
  background: var(--fill);
  color: var(--on-fill);
  font-weight: 600;
}
.who {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 2px 0 0;
}
.who small {
  color: var(--text-2);
  font-size: 13px;
}
.numbers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.numbers span {
  min-width: 44px;
  padding-left: 7px;
  border-left: 3px solid var(--team);
  font-size: 13px;
  font-weight: 600;
}
.numbers button,
.numbers input {
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  font:
    600 15px var(--figures),
    sans-serif;
  text-align: center;
}
.numbers button.seen {
  background: var(--surface-2);
  color: var(--text);
}
.numbers button:hover {
  box-shadow: inset 0 0 0 2px var(--team);
}
.numbers button[aria-pressed='true'] {
  background: var(--team);
  color: var(--ink);
}
.numbers input {
  width: 46px;
  border: 1px dashed var(--line);
  color: var(--text);
  font-size: 13px;
}
</style>
