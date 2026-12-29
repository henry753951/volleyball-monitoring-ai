/**
 * What a person marked belongs to the contact that was made from that mark. The model may add
 * contacts in between, so the place in the order only counts when the analysis was made from
 * another submission and knows none of these marks.
 */
export function markOfContact<T extends { submissionKeyPointId: string; ordinal: number }>(
  contacts: readonly { keyPointId: string; sourceKeyPointId: string | null }[],
  marks: readonly T[],
) {
  const byPoint = new Map(marks.map(mark => [mark.submissionKeyPointId, mark]))
  const byOrdinal = new Map(marks.map(mark => [mark.ordinal, mark]))
  const named = (contact: (typeof contacts)[number]) =>
    byPoint.get(contact.sourceKeyPointId ?? '') ?? byPoint.get(contact.keyPointId)
  const own = contacts.some(named)
  return (contact: (typeof contacts)[number] & { sequenceIndex: number }): T | null =>
    named(contact) ?? (own ? null : (byOrdinal.get(contact.sequenceIndex + 1) ?? null))
}
