<script setup lang="ts">
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Trash2, Undo2, X } from 'lucide-vue-next'
import { useEventListener } from '@vueuse/core'
import { computed, ref, shallowRef, watch } from 'vue'
import type { HitEditor } from '~/composables/useHitEditor'
import type { MatchRosterEntry } from '~/lib/coreDomain'
import { hitVar } from '~/utils/hitColors'
import { HIT_KINDS, isSeenAt, type HitKind } from '~/utils/markedHits'

/** Everything about one hit, beside it: what kind, who, when. Every choice is saved at once. */
const props = defineProps<{
  editor: HitEditor
  /** What it points at, and follows. */
  anchor: { getBoundingClientRect: () => DOMRect }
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
const { target, hit, hits, people, pointedAt, saving } = editor
/** What is worked with while the window is open; a press anywhere else closes it. */
const TOOLS =
  '.video-stage, .transport-bar, .ruler-row, .buffer-status, .playhead, .keypoint-dot, .timeline-mask.selected'
function pressOutside(event: Event) {
  const { originalEvent } = (event as CustomEvent<{ originalEvent: Event }>).detail
  if ((originalEvent.target as Element | null)?.closest?.(TOOLS)) event.preventDefault()
}
/** Shown as chosen from the press on, not only when the server has answered. */
const pressed = shallowRef<{ kind?: HitKind; playerId?: string }>({})
watch([saving, target], ([busy, open], [, before]) => {
  if (!busy || !open || open.about !== before?.about) pressed.value = {}
})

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
  return open?.about === 'hit' ? (hit.value?.frame ?? props.frame) : props.frame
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
  if (target.value?.about === 'person' && nearHit.value) return
  pressed.value = { ...pressed.value, kind: next }
  const open = target.value
  if (open?.about === 'hit') void editor.setKind(next)
  else if (open) void editor.add(props.frame, next, open.trackId)
}
const title = computed(() => {
  const open = target.value
  if (open?.about === 'person')
    return person.value?.player ? `${person.value.player.jersey} 號` : '這是誰？'
  return `第 ${number.value} 次擊球`
})
const who = computed(() => {
  const player = person.value?.player ?? hit.value?.player
  if (player) return `${player.jersey} 號 ${player.name}`
  return '誰打的？'
})
const hint = computed(() =>
  target.value?.about === 'hit' && pointedAt.value === null ? '點畫面可換人' : '',
)

function choosePlayer(id: string) {
  if (editor.choosePlayer(id)) pressed.value = { ...pressed.value, playerId: id }
}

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
  if (known) choosePlayer(known.id)
  else emit('new-number', { teamId: team.id, jersey })
}

/** Everything that is shown. It stays as it was while the window closes. */
const shown = computed<Shown | null>(before => {
  const open = target.value
  if (!open || (open.about === 'hit' && !hit.value)) return before ?? null
  return {
    about: open.about,
    title: title.value,
    who: who.value,
    hint: hint.value,
    first: number.value <= 1,
    last: number.value >= hits.value.length,
    movable: hit.value?.movable ?? false,
    away: hit.value ? Math.abs(props.frame - hit.value.frame) > 1 : false,
    kind: pressed.value.kind ?? kind.value,
    playerId: pressed.value.playerId ?? playerId.value,
    kinds: open.about === 'hit' || !nearHit.value,
    seen: seen.value,
    groups: groups.value,
    near:
      open.about === 'person' && nearHit.value && nearHit.value.trackId !== open.trackId
        ? nearNumber.value
        : null,
  }
})
interface Shown {
  about: 'hit' | 'person'
  title: string
  who: string
  hint: string
  first: boolean
  last: boolean
  movable: boolean
  /** The picture shows another moment than the hit. */
  away: boolean
  kind: HitKind | null
  playerId: string | null
  kinds: boolean
  seen: ReadonlySet<string>
  groups: typeof groups.value
  /** The hit that the clicked person could have made. */
  near: number | null
}
function giveHit() {
  const open = target.value
  if (open?.about === 'person' && nearHit.value) void editor.setHitter(open.trackId, nearHit.value)
}
function move(by: number) {
  if (hit.value) void editor.moveTo(hit.value.frame + by)
}

/* While it is open its keys come before those of the page. */
function onKey(event: KeyboardEvent) {
  const typing =
    event.target instanceof HTMLElement &&
    event.target.closest('input, textarea, select, [contenteditable]')
  const done = (work: () => unknown) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    work()
  }
  if (event.key === 'Escape' && target.value) return done(editor.close)
  if (typing) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')
    return editor.lastStep.value ? done(editor.undo) : undefined
  if (!target.value) return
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
  <UiPopover
    :open="target !== null"
    :reference="anchor"
    :aria-label="shown?.title"
    :side-offset="10"
    :collision-padding="10"
    quiet
    @update:open="!$event && editor.close()"
    @outside="pressOutside"
  >
    <section v-if="shown" class="hit-window" data-hit-window>
      <header>
        <template v-if="shown.about === 'hit'">
          <button
            type="button"
            class="plain"
            aria-label="前一次擊球"
            title="前一次（↑）"
            :disabled="shown.first"
            @click="emit('step', -1)"
          >
            <ChevronLeft :size="18" />
          </button>
          <b>{{ shown.title }}</b>
          <button
            type="button"
            class="plain"
            aria-label="後一次擊球"
            title="後一次（↓）"
            :disabled="shown.last"
            @click="emit('step', 1)"
          >
            <ChevronRight :size="18" />
          </button>
          <span class="who">{{ shown.who }}</span>
          <small>{{ shown.hint }}</small>
        </template>
        <b v-else>{{ shown.title }}</b>
        <span class="space" />
        <template v-if="shown.movable">
          <button v-if="shown.away" type="button" class="plain word" @click="editor.moveTo(frame)">
            移到現在畫面
          </button>
          <button
            type="button"
            class="plain"
            title="早一格"
            aria-label="擊球早一格"
            @click="move(-1)"
          >
            <ArrowLeft :size="16" />
          </button>
          <button
            type="button"
            class="plain"
            title="晚一格"
            aria-label="擊球晚一格"
            @click="move(1)"
          >
            <ArrowRight :size="16" />
          </button>
        </template>
        <button
          type="button"
          class="plain"
          :disabled="!editor.lastStep.value"
          :title="editor.lastStep.value ? `復原：${editor.lastStep.value}` : '復原'"
          aria-label="復原"
          @click="editor.undo"
        >
          <Undo2 :size="16" />
        </button>
        <button
          v-if="shown.about === 'hit'"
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

      <button v-if="shown.near" type="button" class="his" @click="giveHit">
        第 {{ shown.near }} 次擊球是他打的
      </button>
      <div
        v-if="shown.kinds"
        class="kinds"
        role="group"
        :aria-label="shown.about === 'hit' ? '種類' : '加一次擊球'"
      >
        <span v-if="shown.about === 'person'">加一次</span>
        <button
          v-for="(item, index) in HIT_KINDS"
          :key="item.key"
          type="button"
          :style="{ '--kind': hitVar(item.key) }"
          :aria-pressed="shown.kind === item.key"
          :title="`按 ${index + 1}`"
          @click="chooseKind(item.key)"
        >
          {{ item.label }}
        </button>
      </div>

      <div v-for="group in shown.groups" :key="group.team.id" class="numbers">
        <span :style="{ '--team': group.team.color }">{{ group.team.name }}</span>
        <button
          v-for="player in group.players"
          :key="player.id"
          type="button"
          :class="{ seen: shown.seen.has(player.id) }"
          :style="{ '--team': group.team.color, '--ink': group.team.ink }"
          :aria-pressed="player.id === shown.playerId"
          :aria-label="`${player.jerseyNumber} 號 ${player.name}`"
          :title="player.name"
          @click="choosePlayer(player.id)"
        >
          {{ player.jerseyNumber }}
        </button>
        <input
          v-model="typed"
          inputmode="numeric"
          maxlength="2"
          placeholder="其他"
          :aria-label="`${group.team.name} 其他背號`"
          title="打完按 Enter"
          @keydown.enter.prevent="addNumber(group.team)"
        />
      </div>
    </section>
  </UiPopover>
</template>

<style scoped>
.hit-window {
  display: grid;
  gap: 6px;
  max-width: calc(100vw - 40px);
  min-width: 400px;
  font-size: 14px;
}
header {
  display: flex;
  align-items: center;
  gap: 2px;
}
header b {
  padding: 0 4px;
  white-space: nowrap;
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
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  align-items: center;
  gap: 4px;
}
.kinds button,
.numbers button,
.plain {
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}
.kinds button:active,
.numbers button:active {
  transform: scale(0.96);
}
.kinds button {
  height: 36px;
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
  padding-left: 6px;
  color: var(--text);
  white-space: nowrap;
}
header small {
  padding-left: 8px;
  color: var(--text-2);
  font-size: 13px;
  white-space: nowrap;
}
.kinds span {
  color: var(--text-2);
  font-size: 13px;
}
.numbers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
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
  width: 31px;
  height: 32px;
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
