export interface EffectiveContactFrameSource {
  keyPointId: string
  anchorFrameIndex: bigint
  resolvedFrameIndex: bigint | null
}

/**
 * Canonical effective-frame precedence shared by every read model.
 *
 * Human review is authoritative, then the persisted resolved frame produced by
 * analysis, and only then the original anchor. Keeping this in one helper
 * prevents the annotation timeline and replay projection from drifting apart.
 */
export function resolveEffectiveContactFrame(
  event: EffectiveContactFrameSource,
  timeCorrections: ReadonlyMap<string, bigint>,
) {
  return timeCorrections.get(event.keyPointId) ?? event.resolvedFrameIndex ?? event.anchorFrameIndex
}

/** Microseconds of the clip. `movedTo` is the frame of a contact that no longer is where it was. */
export function effectiveContactTimeUs(
  anchorTimeUs: bigint | null,
  movedTo: bigint | undefined,
  manifest: { fpsNum: number; fpsDen: number } | null | undefined,
) {
  if (movedTo === undefined && anchorTimeUs !== null) return anchorTimeUs
  const { fpsNum, fpsDen } = manifest ?? { fpsNum: 60, fpsDen: 1 }
  return ((movedTo ?? 0n) * 1_000_000n * BigInt(fpsDen)) / BigInt(fpsNum)
}
