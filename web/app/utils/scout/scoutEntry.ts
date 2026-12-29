import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { actorFields } from './scoutDisplay'
import type { ScoutNote, ScoutRow } from './scouting'

/** The first pass of a rally, one touch after the other, as somebody who checks it goes through it. */
export const SCOUT_STEPS = [
  { key: 'hasReception', label: '接發', group: 'receive', actor: 'receiverId', at: 'seconds' },
  { key: 'hasSet', label: '舉球', group: 'set', actor: 'setterId', at: 'setterSeconds' },
  { key: 'hasAttack', label: '攻擊', group: 'attack', actor: 'attackerId', at: 'attackSeconds' },
] as const
export type ScoutStep = (typeof SCOUT_STEPS)[number]
export type ScoutActor = ScoutStep['actor']

/** Said in the words of a bench. Other words that are in a record already stay possible. */
export const SCOUT_WORDS = {
  quality: ['到位', '半到位', '不到位', '失誤'],
  result: ['得分', '被接起', '被攔', '失誤'],
  attackPosition: ['4 號位', '3 號位', '2 號位', '後排'],
  attackType: ['強攻', '快攻', '輕吊', '推打'],
} as const
export type ScoutWordField = keyof typeof SCOUT_WORDS
export function wordsFor(field: ScoutWordField, rows: readonly ScoutRow[], own: string | null) {
  const used = rows.flatMap(row => row[field] ?? [])
  return [...new Set<string>([...SCOUT_WORDS[field], ...used, ...(own ? [own] : [])])].slice(0, 8)
}

type Player = CoachMatchAnalytics['players'][number]
/** Rallies before and after this one in which a player who touched the ball is likely on court. */
const NEAR_RALLIES = 3
const ACTIONS: Record<ScoutActor, readonly string[]> = {
  receiverId: ['receive', 'receiving', 'reception', 'serve_receive', 'dig', 'digging'],
  setterId: ['set', 'setting'],
  attackerId: ['spike', 'spiking', 'attack', 'attacking'],
}
/**
 * Who it may have been: those who were on court around this rally first, and among them who does
 * this most often. The others of the team follow by their numbers.
 */
export function likelyPlayers(
  analytics: CoachMatchAnalytics,
  row: Pick<ScoutRow, 'setNumber' | 'ordinal' | 'teamId'>,
  actor: ScoutActor,
): { near: Player[]; others: Player[] } {
  const near = new Map<string, number>()
  const often = new Map<string, number>()
  for (const hit of analytics.action_events ?? []) {
    const id = hit.roster_entry_id
    if (!id) continue
    if (ACTIONS[actor].includes(hit.action_key)) often.set(id, (often.get(id) ?? 0) + 1)
    if (
      hit.set_number === row.setNumber &&
      Math.abs(hit.rally_ordinal - row.ordinal) <= NEAR_RALLIES
    )
      near.set(id, (near.get(id) ?? 0) + 1)
  }
  const team = analytics.players
    .filter(player => player.team_id === row.teamId)
    .toSorted((a, b) => a.jersey_number.localeCompare(b.jersey_number, 'zh', { numeric: true }))
  const score = (player: Player) => often.get(player.roster_entry_id) ?? 0
  return {
    near: team
      .filter(player => near.has(player.roster_entry_id))
      .toSorted((a, b) => score(b) - score(a)),
    others: team.filter(player => !near.has(player.roster_entry_id)),
  }
}

/** What follows from a touch that did not happen: nobody did it, and nothing came after it. */
export function tidyNote(changes: ScoutNote): ScoutNote {
  const note = { ...changes }
  const drop = (...keys: (keyof ScoutNote)[]) => keys.forEach(key => delete note[key])
  if (note.hasReception === false)
    drop('receiverId', 'quality', 'hasSet', 'setterId', 'organization', 'targetId', 'hasAttack')
  if (note.hasSet === false) drop('setterId', 'targetId', 'organization')
  if (note.hasAttack === false || note.hasReception === false)
    drop('attackerId', 'attackPosition', 'attackType', 'landing', 'result')
  return note
}

/** The person who hit the set is the one it was for, unless somebody says otherwise. */
export function withActor(changes: ScoutNote, actor: ScoutActor, id: string | null): ScoutNote {
  const step = SCOUT_STEPS.find(item => item.actor === actor)!
  const next: ScoutNote = { ...changes, [actor]: id }
  if (id) next[step.key] = true
  if (actor === 'attackerId') next.targetId = id
  if (actor === 'setterId' && id && next.targetId === id) next.targetId = null
  return next
}

/** What the machine found becomes the word of a person. */
export function confirmedNote(changes: ScoutNote, row: ScoutRow): ScoutNote {
  const note: ScoutNote = { ...changes, teamId: row.teamId }
  for (const key of actorFields) if (row[key]) note[key] = row[key]
  for (const { key } of SCOUT_STEPS) if (row[key] !== null) note[key] = row[key]
  if (!note.targetId && note.attackerId && note.attackerId !== note.setterId)
    note.targetId = note.attackerId
  return note
}
