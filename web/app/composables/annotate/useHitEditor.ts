import { computed, readonly, ref, shallowRef, watch, type Ref } from 'vue'
import { ANALYSIS_REVIEW_SCHEMA_VERSION } from '@volleyball-monitoring/contracts'
import type { AnalysisReviewOperation } from '@volleyball-monitoring/contracts'
import type { CoachRallyReplay, createCoachDomainClient } from '~/lib/coach/coachDomain'
import {
  HIT_KINDS,
  isSeenAt,
  markedHits,
  meaningOfPlayer,
  seenPeople,
  type HitKind,
  type MarkedHit,
} from '~/utils/annotate/markedHits'

/** What the small window is about, and where on the screen it points to. */
export type HitWindowTarget = { x: number; y: number } & (
  | { about: 'hit'; hitId: string }
  | { about: 'person'; trackId: number }
)
type Step = { what: string; undo: () => Promise<unknown> }
const MOST_STEPS = 50
const KIND_RETRY_MS = [0, 600, 2_000]

/** Changes hits in one step: every choice is saved at once, and can be taken back. */
export function useHitEditor(options: {
  coach: Pick<
    ReturnType<typeof createCoachDomainClient>,
    'setHitKind' | 'assignTrackIdentity' | 'clearTrackIdentity'
  >
  replay: Readonly<Ref<CoachRallyReplay | null>>
  /** Reads the rally again; what comes back is what counts. */
  refresh: () => Promise<unknown>
  seekFrame: (frame: number) => void
  /** Who most likely hit the ball in this frame, when nobody was pointed at. */
  guessHitter?: (frame: number) => number | null
  notify: (message: {
    level: 'success' | 'error' | 'info'
    title: string
    /** Offers to take it back. */
    undo?: boolean
  }) => void
}) {
  const { replay } = options
  const target = shallowRef<HitWindowTarget | null>(null)
  /** Pointed at in the picture, so a number that is chosen next is their name. */
  const pointedAt = ref<number | null>(null)
  const saving = ref(false)
  const steps = shallowRef<Step[]>([])
  const hits = computed(() => markedHits(replay.value))
  const people = computed(() => seenPeople(replay.value))
  const hit = computed(() => {
    const open = target.value
    return open?.about === 'hit' ? (hits.value.find(item => item.id === open.hitId) ?? null) : null
  })
  const run = () => replay.value?.analysis ?? null

  // Without the hit or the person there is nothing left to change.
  watch(
    () => {
      const open = target.value
      if (!open) return true
      return open.about === 'hit'
        ? hit.value !== null
        : people.value.some(person => person.trackId === open.trackId)
    },
    there => {
      if (!there) close()
    },
    { flush: 'sync' },
  )
  /** The rally that the steps belong to; between two rallies there is none for a moment. */
  let rallyId: string | null = null
  watch(
    () => replay.value?.rally.id,
    id => {
      if (!id || id === rallyId) return
      rallyId = id
      steps.value = []
    },
    { immediate: true, flush: 'sync' },
  )

  type Run = NonNullable<ReturnType<typeof run>>
  /** For the rally it was made in, even if another one is open when its turn comes. */
  async function patch(made: Run, ...operations: AnalysisReviewOperation[]) {
    const now = run()
    const analysis = now?.id === made.id ? now : made
    const response = await fetch(
      `/api/v1/analysis-runs/${encodeURIComponent(analysis.id)}/review`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          schema_version: ANALYSIS_REVIEW_SCHEMA_VERSION,
          client_patch_id: crypto.randomUUID(),
          base_revision: analysis.review_revision ?? '0',
          operations,
        }),
      },
    )
    if (!response.ok) throw new Error(`review ${response.status}`)
  }

  let line: Promise<unknown> = Promise.resolve()
  let waiting = 0
  /** One after the other, so that every change starts from what the one before has made. */
  function save(work: () => Promise<Step | null>) {
    const madeIn = rallyId
    waiting += 1
    saving.value = true
    const next = line.then(async () => {
      try {
        const step = await work()
        if (step && madeIn === rallyId) steps.value = [...steps.value.slice(1 - MOST_STEPS), step]
        await options.refresh()
        return true
      } catch (cause) {
        console.warn('[hit editor]', cause)
        options.notify({ level: 'error', title: '沒有存成，請再試一次' })
        await options.refresh().catch(() => undefined)
        return false
      } finally {
        waiting -= 1
        saving.value = waiting > 0
      }
    })
    line = next
    return next
  }

  const kindName = (kind: HitKind | null) =>
    HIT_KINDS.find(item => item.key === kind)?.label ?? '擊球'
  /** As it is when its turn comes: a change before it may have been saved meanwhile. */
  const hitNow = (made: Run, before: MarkedHit) =>
    (run()?.id === made.id && hits.value.find(item => item.id === before.id)) || before

  function setKind(kind: HitKind) {
    const chosen = hit.value
    const analysis = run()
    if (!chosen || !analysis) return
    const input = { analysisRunId: analysis.id, contactId: chosen.id }
    return save(async () => {
      const now = hitNow(analysis, chosen)
      if (now.kind === kind && now.kindByHand) return null
      const before = now.kindByHand ? now.kind : null
      await options.coach.setHitKind({ ...input, kind })
      return {
        what: `改成${kindName(kind)}`,
        undo: () => options.coach.setHitKind({ ...input, kind: before }),
      }
    })
  }

  /** The hit was made by somebody else in the picture; it stays the kind it is. */
  function setHitter(trackId: number, by = hit.value) {
    const analysis = run()
    if (!by || !analysis) return
    return save(async () => {
      const { id, kind, kindByHand, trackId: before } = hitNow(analysis, by)
      if (before === trackId) return null
      if (kind && !kindByHand)
        await options.coach.setHitKind({ analysisRunId: analysis.id, contactId: id, kind })
      await patch(analysis, { op: 'set_contact_actor', key_point_id: id, track_id: trackId })
      return {
        what: '改了是誰打的',
        undo: async () => {
          await patch(analysis, { op: 'set_contact_actor', key_point_id: id, track_id: before })
          if (kind && !kindByHand)
            await options.coach.setHitKind({
              analysisRunId: analysis.id,
              contactId: id,
              kind: null,
            })
        },
      }
    })
  }

  /** Says who somebody is. The server takes the name on to the other rallies by itself. */
  function namePerson(trackId: number, rosterEntryId: string) {
    const analysis = run()
    if (!analysis) return
    const person = { analysisRunId: analysis.id, trackId }
    const nameNow = () => people.value.find(item => item.trackId === trackId)?.player?.id ?? null
    const known = nameNow()
    const assign = (id: string) =>
      options.coach.assignTrackIdentity({ ...person, rosterEntryId: id })
    return save(async () => {
      const before = run()?.id === analysis.id ? nameNow() : known
      if (before === rosterEntryId) return null
      await assign(rosterEntryId)
      options.notify({ level: 'success', title: '已標上' })
      return {
        what: '改了他是誰',
        undo: () => (before ? assign(before) : options.coach.clearTrackIdentity(person)),
      }
    })
  }

  function choosePlayer(rosterEntryId: string) {
    const open = target.value
    if (open?.about === 'person') return namePerson(open.trackId, rosterEntryId)
    const now = hit.value
    if (!now) return
    const meaning = meaningOfPlayer(people.value, now, rosterEntryId, pointedAt.value)
    if (!meaning) {
      options.notify({ level: 'info', title: '先點畫面上打球的人' })
      return
    }
    return 'hitter' in meaning ? setHitter(meaning.hitter) : namePerson(meaning.name, rosterEntryId)
  }

  async function kindOfNew(input: { analysisRunId: string; contactId: string; kind: HitKind }) {
    for (const wait of KIND_RETRY_MS) {
      if (wait) await new Promise(resolve => setTimeout(resolve, wait))
      try {
        return await options.coach.setHitKind(input)
      } catch (cause) {
        console.warn('[hit editor]', cause)
      }
    }
    options.notify({ level: 'error', title: '擊球加好了，但種類沒有存成，請再選一次' })
  }

  /** Returns the new hit, or null when it could not be saved. */
  async function add(frame: number, kind: HitKind, trackId: number | null) {
    const analysis = run()
    if (!analysis) return null
    const id = crypto.randomUUID()
    const hitter = trackId ?? options.guessHitter?.(frame) ?? null
    const saved = await save(async () => {
      await patch(analysis, {
        op: 'add_contact',
        contact_id: id,
        frame_index: String(frame),
        track_id: hitter,
      })
      // The hit is there now. Without its kind it is only half said, never a reason to add it again.
      await kindOfNew({ analysisRunId: analysis.id, contactId: id, kind })
      return {
        what: `新增${kindName(kind)}`,
        undo: () => patch(analysis, { op: 'delete_contact', contact_id: id }),
      }
    })
    if (!saved) return null
    const open = target.value
    if (open) target.value = { about: 'hit', hitId: id, x: open.x, y: open.y }
    return id
  }

  function remove() {
    const now = hit.value
    const analysis = run()
    if (!now || !analysis) return
    target.value = null
    return save(async () => {
      await patch(analysis, { op: 'delete_contact', contact_id: now.id })
      options.notify({ level: 'success', title: `刪除了一次${now.label}`, undo: true })
      return {
        what: `刪除${now.label}`,
        undo: () => patch(analysis, { op: 'restore_contact', contact_id: now.id }),
      }
    })
  }

  /** To a frame, or some frames from where it is when its turn comes. */
  function moveTo(to: number | { by: number }) {
    const chosen = hit.value
    const analysis = run()
    if (!analysis || !chosen?.movable) return
    return save(async () => {
      const now = hitNow(analysis, chosen)
      const frame = typeof to === 'number' ? to : now.frame + to.by
      if (frame < 0 || frame === now.frame) return null
      const here = run()?.id === analysis.id
      const at = here ? hits.value.findIndex(item => item.id === now.id) : -1
      if (
        at >= 0 &&
        (frame <= (hits.value[at - 1]?.frame ?? -1) || frame >= (hits.value[at + 1]?.frame ?? 1e9))
      ) {
        options.notify({ level: 'info', title: '不能越過前後的擊球' })
        return null
      }
      const them = here ? people.value.find(person => person.trackId === now.trackId) : undefined
      const place = (target: number): AnalysisReviewOperation[] => [
        { op: 'set_contact_time', key_point_id: now.id, frame_index: String(target) },
        // Moved by hand, it still belongs to the same person.
        ...(them && isSeenAt(them, target)
          ? [
              {
                op: 'set_contact_actor' as const,
                key_point_id: now.id,
                track_id: them.trackId,
              },
            ]
          : []),
      ]
      if (here) options.seekFrame(frame)
      await patch(analysis, ...place(frame))
      return { what: '移動擊球', undo: () => patch(analysis, ...place(now.frame)) }
    })
  }

  function undo() {
    // Whoever was pointed at belongs to the change that goes away.
    pointedAt.value = null
    return save(async () => {
      const step = steps.value.at(-1)
      if (!step) return null
      await step.undo()
      steps.value = steps.value.slice(0, -1)
      options.notify({ level: 'info', title: `已復原：${step.what}` })
      return null
    })
  }

  function open(next: HitWindowTarget) {
    pointedAt.value = null
    target.value = next
  }
  function close() {
    pointedAt.value = null
    target.value = null
  }
  /** Somebody was clicked in the picture while a hit is open: it was them. */
  function pointAt(trackId: number) {
    const now = target.value
    pointedAt.value = trackId
    if (now?.about === 'hit') return setHitter(trackId)
    if (now?.about === 'person') target.value = { ...now, trackId }
  }

  return {
    target: readonly(target),
    pointedAt: readonly(pointedAt),
    saving: readonly(saving),
    lastStep: computed(() => steps.value.at(-1)?.what ?? null),
    hits,
    people,
    hit,
    open,
    close,
    pointAt,
    setKind,
    setHitter,
    choosePlayer,
    add,
    remove,
    moveTo,
    undo,
  }
}
export type HitEditor = ReturnType<typeof useHitEditor>
