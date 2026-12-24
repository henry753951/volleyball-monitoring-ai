import { createHash } from 'node:crypto'
import type { PrismaClient } from '@volleyball-monitoring/db'
import { UserRole } from '@volleyball-monitoring/db/client'

export interface SharedCoachRead {
  payload: Record<string, unknown>
  contentHash: string
}

interface CacheEntry {
  matchId: string
  startedAt: number
  value: Promise<SharedCoachRead | null>
}

/** Viewers of one match poll the same document; one read answers those that ask together. */
export const COACH_READ_SHARE_MS = 1_000

/** Pages that change the match read it straight after their change, so they never get a shared read. */
const EDITING_PROFILES = new Set(['annotation', 'full'])

async function hashedRead(
  load: () => Promise<Record<string, unknown> | null>,
): Promise<SharedCoachRead | null> {
  const payload = await load()
  return payload ? { payload, contentHash: coachContentHash(payload) } : null
}

export class CoachReadCache {
  private readonly entries = new Map<string, CacheEntry>()

  constructor(
    private readonly shareMs = COACH_READ_SHARE_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** Age counts from the start of the read, so an answer never predates a request by more than shareMs. */
  read(
    matchId: string,
    variant: string,
    load: () => Promise<Record<string, unknown> | null>,
  ): Promise<SharedCoachRead | null> {
    const key = `${matchId}:${variant}`
    const current = this.entries.get(key)
    if (current && this.now() - current.startedAt < this.shareMs) return current.value
    const entry: CacheEntry = {
      matchId,
      startedAt: this.now(),
      value: hashedRead(load),
    }
    this.entries.set(key, entry)
    const drop = () => {
      if (this.entries.get(key) === entry) this.entries.delete(key)
    }
    // The documents are megabytes: let go of them as soon as nobody can be given them any more.
    entry.value.then(() => {
      const left = this.shareMs - (this.now() - entry.startedAt)
      if (left <= 0) drop()
      else setTimeout(drop, left).unref()
    }, drop)
    return entry.value
  }

  invalidate(matchId: string) {
    for (const [key, entry] of this.entries) if (entry.matchId === matchId) this.entries.delete(key)
  }
}

export const coachReadCache = new CoachReadCache()

export function coachContentHash(payload: unknown) {
  return createHash('sha256').update(JSON.stringify(payload)).digest('base64url').slice(0, 27)
}

/** Shared answers skip the filter inside the read, so membership is checked for every request. */
export async function canReadCoachMatch(
  database: PrismaClient,
  input: { matchId: string; userId: string; role: UserRole },
) {
  const match = await database.match.findFirst({
    where: {
      id: input.matchId,
      ...(input.role === UserRole.ADMIN ? {} : { members: { some: { userId: input.userId } } }),
    },
    select: { id: true },
  })
  return match !== null
}

/**
 * Answer for a caller that sent `knownHash` (an empty string asks for the hash only).
 * Callers without it never come here and get the plain document.
 */
export async function readCoachDocument(input: {
  database: PrismaClient
  cache: CoachReadCache
  identity: { id: string; role: UserRole }
  matchId: string
  kind: 'state' | 'analytics'
  profile: string
  knownHash: string
  load: () => Promise<Record<string, unknown> | null>
}) {
  const allowed = await canReadCoachMatch(input.database, {
    matchId: input.matchId,
    userId: input.identity.id,
    role: input.identity.role,
  })
  if (!allowed) return null
  const shared = EDITING_PROFILES.has(input.profile)
    ? await hashedRead(input.load)
    : await input.cache.read(input.matchId, `${input.kind}:${input.profile}`, input.load)
  if (!shared) return null
  if (shared.contentHash === input.knownHash)
    return { unchanged: true, content_hash: shared.contentHash }
  return { ...shared.payload, profile: input.profile, content_hash: shared.contentHash }
}
