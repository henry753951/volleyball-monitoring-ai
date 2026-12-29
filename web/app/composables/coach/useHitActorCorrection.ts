import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import type { CoachPlayerActionEvent } from '~/utils/coach/coachPlayerActions'

type Contact = NonNullable<CoachRallyReplay['analysis']>['contact_events'][number]

function contactOfEvent(event: CoachPlayerActionEvent | null, replay: CoachRallyReplay | null) {
  const contacts = replay?.analysis?.contact_events ?? []
  if (!event || !contacts.length) return null
  if (event.contactId) return contacts.find(item => item.key_point_id === event.contactId) ?? null
  const target = BigInt(event.anchorTimeUs)
  const distance = (contact: Contact) => {
    const difference = BigInt(contact.anchor_time_us) - target
    return difference < 0n ? -difference : difference
  }
  return contacts.reduce((closest, contact) =>
    distance(contact) < distance(closest) ? contact : closest,
  )
}

function peopleAt(replay: CoachRallyReplay, contact: Contact) {
  const frame = BigInt(contact.resolved_frame_index ?? contact.anchor_frame_index)
  return (replay.analysis?.tracks ?? []).filter(
    track => BigInt(track.first_frame_index) <= frame && BigInt(track.last_frame_index) >= frame,
  )
}

/** Who made the open hit, who else could have, and saving another name for it. */
export function useHitActorCorrection(options: {
  event: Readonly<Ref<CoachPlayerActionEvent | null>>
  replay: Readonly<Ref<CoachRallyReplay | null>>
  saved: (event: CoachPlayerActionEvent) => Promise<unknown>
}) {
  const { event, replay } = options
  /** The next answer of the server still has the old name. */
  const corrected = shallowRef(new Map<string, string | null>())
  const pending = ref(false)
  const error = ref<string | null>(null)
  const reviewRunId = computed(() => {
    const id = event.value?.analysisRunId
    return id && id !== 'human-ball-event' ? id : null
  })
  const review = useAnalysisReview(reviewRunId)
  const contact = computed(() => contactOfEvent(event.value, replay.value))

  const actorId = computed(() => {
    const id = event.value?.id
    if (!id) return null
    return corrected.value.has(id)
      ? (corrected.value.get(id) ?? null)
      : (contact.value?.ball_event?.actor?.roster_entry_id ?? null)
  })
  /** Players seen in the picture at the hit; null while that is not known. */
  const availableIds = computed(() =>
    replay.value?.analysis && contact.value
      ? new Set(
          peopleAt(replay.value, contact.value)
            .map(track => track.identity?.roster_entry_id)
            .filter((id): id is string => Boolean(id)),
        )
      : null,
  )
  /** Somebody in the picture has no name yet, so a missing player can be one of them. */
  const unnamedSeen = computed(() =>
    Boolean(
      replay.value?.analysis &&
      contact.value &&
      peopleAt(replay.value, contact.value).some(track => !track.identity?.roster_entry_id),
    ),
  )
  watch(
    () => event.value?.id,
    () => (error.value = null),
  )

  async function correct(rosterEntryId: string | null) {
    const current = event.value
    if (!current || !replay.value || !contact.value) return
    if (!reviewRunId.value) {
      error.value = '這一球要到標註工具修改。'
      return
    }
    pending.value = true
    error.value = null
    try {
      if (rosterEntryId === null) review.clearContactActorOverride(contact.value.key_point_id)
      else {
        const track = peopleAt(replay.value, contact.value).find(
          item => item.identity?.roster_entry_id === rosterEntryId,
        )
        if (!track) {
          error.value = '擊球時畫面中找不到這位球員。'
          return
        }
        review.setContactActor(contact.value.key_point_id, track.track_id)
      }
      await review.applyChanges()
      corrected.value = new Map(corrected.value).set(current.id, rosterEntryId)
      await options.saved(current)
    } catch (cause) {
      console.warn('[hit correction]', cause)
      error.value = '沒有存成，請再試一次。'
    } finally {
      pending.value = false
    }
  }

  return { actorId, availableIds, unnamedSeen, pending, error, correct }
}
