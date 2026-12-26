import type { Prisma } from '@volleyball-monitoring/db/client'

interface CourtLock {
  captureSessionId: string | null
  fromUs: string
  courtToImage: number[]
}

/**
 * The court that a person locked for this moment; `null` leaves it to the model. The server checks
 * every court before it stores it, see `server/src/services/court-lines.ts`.
 */
export async function lockedCourt(
  database: Pick<Prisma.TransactionClient, '$queryRaw'>,
  input: { matchId: string; captureSessionId: string; atUs: bigint },
): Promise<number[] | null> {
  const [row] = await database.$queryRaw<
    Array<{ courtLines: { mode?: string; locks?: CourtLock[] } | null }>
  >`SELECT "courtLines" FROM "Match" WHERE "id" = CAST(${input.matchId} AS uuid)`
  if (row?.courtLines?.mode !== 'locked') return null
  const own = (row.courtLines.locks ?? []).filter(
    lock =>
      BigInt(lock.fromUs) <= input.atUs &&
      (lock.captureSessionId === null || lock.captureSessionId === input.captureSessionId),
  )
  // A lock of this recording was set for a camera that moved; it stands above the general one.
  const best = own.toSorted(
    (left, right) =>
      Number(left.captureSessionId !== null) - Number(right.captureSessionId !== null) ||
      (BigInt(left.fromUs) < BigInt(right.fromUs) ? -1 : 1),
  )
  return best.at(-1)?.courtToImage ?? null
}
