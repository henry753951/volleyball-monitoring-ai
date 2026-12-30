import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'

/** All player keys are per-team roster IDs. A track or a shirt number alone is not an identity. */
export interface ScoutFields {
  teamId: string | null
  hasReception: boolean | null
  receiverId: string | null
  quality: string | null
  receiveType: string | null
  rotation: string | null
  occurrence: string | null
  lineup: (string | null)[]
  organization: 'normal' | 'repair' | null
  hasSet: boolean | null
  setterId: string | null
  targetId: string | null
  hasAttack: boolean | null
  attackerId: string | null
  attackPosition: string | null
  attackType: string | null
  landing: string | null
  result: string | null
  ruleVersion: string | null
  notes: string | null
}
export type ScoutNote = Partial<ScoutFields>
export type ScoutSource = 'manual' | 'machine' | 'unknown'
export interface ScoutRow extends ScoutFields {
  rallyId: string
  matchId: string
  setNumber: number
  ordinal: number
  seconds: number | null
  setterSeconds: number | null
  attackSeconds: number | null
  /** Where the ball was set, in shares of the court. */
  setPoint: { x: number; y: number } | null
  attackPoint: { x: number; y: number } | null
  /** The hit that `attackSeconds` is about. */
  attackId: string | null
  winnerTeamId: string | null
  source: ScoutSource
  sources: Record<keyof ScoutFields, ScoutSource>
}
export type ScoutFilter = Partial<ScoutFields> & {
  setNumber?: number
  matchId?: string
  source?: ScoutSource
  targetSource?: ScoutSource
}
export interface ScoutDistribution {
  teamId: string
  setterId: string | null
  organization: ScoutRow['organization']
  quality: string | null
  total: number
  known: number
  unknown: number
  rows: ScoutRow[]
  targets: { targetId: string; count: number; ratio: number; rows: ScoutRow[] }[]
}

type Event = NonNullable<CoachMatchAnalytics['action_events']>[number]
type Match = CoachMatchState['match']
type Rally = Match['rallies'][number]
const blank = (): ScoutFields => ({
  teamId: null,
  hasReception: null,
  receiverId: null,
  quality: null,
  receiveType: null,
  rotation: null,
  occurrence: null,
  lineup: [null, null, null, null, null, null],
  organization: null,
  hasSet: null,
  setterId: null,
  targetId: null,
  hasAttack: null,
  attackerId: null,
  attackPosition: null,
  attackType: null,
  landing: null,
  result: null,
  ruleVersion: null,
  notes: null,
})
const keys = Object.keys(blank()) as (keyof ScoutFields)[]
const present = (x: unknown) => x != null && x !== '' && (!Array.isArray(x) || x.some(Boolean))

/** An analysis time is local to the clip. A fallback submission stamp is in the capture epoch. */
function seconds(event: Event | undefined, rally?: Rally) {
  if (!event || !/^\d+$/.test(event.anchor_time_us)) return null
  const clip = rally?.submission.clip
  const stamp = BigInt(event.anchor_time_us)
  const offset =
    !event.analysis_run_id && clip && stamp >= BigInt(clip.start_capture_time_us)
      ? BigInt(clip.start_capture_time_us)
      : 0n
  const t = stamp - offset
  return clip && t > BigInt(clip.duration_us) ? null : Number(t) / 1e6
}

const serve = (key?: string) => key === 'serve' || key === 'serving'
const set = (key?: string) => key === 'set' || key === 'setting'
const attack = (key?: string) =>
  key === 'spike' || key === 'attack' || key === 'spiking' || key === 'attacking'
// 'receive' also describes a dig in the coach feed. Its predecessor must be the opening serve.
const reception = (key?: string) =>
  key === 'serve_receive' || key === 'receive' || key === 'receiving' || key === 'reception'

function firstPass(
  events: Event[],
  sides: ReadonlyMap<string, string>,
  teamIds: readonly string[],
  rally?: Rally,
) {
  function team(hit?: Event) {
    if (!hit) return null
    const id = hit.roster_entry_id && sides.get(hit.roster_entry_id)
    if (id && hit.team_id && id !== hit.team_id) return null
    if (id || hit.team_id) return id || hit.team_id || null
    const sub = rally?.submission
    return hit.court_side === 'left'
      ? (sub?.left_team_id ?? null)
      : hit.court_side === 'right'
        ? (sub?.right_team_id ?? null)
        : null
  }
  const fields = blank()
  const first = events[0]
  const server = serve(first?.action_key) ? first : undefined
  const i = server ? 1 : 0
  const next = events[i]
  const pass = (server ? reception(next?.action_key) : next?.action_key === 'serve_receive')
    ? next
    : undefined
  const serving = team(server)
  const other =
    serving && teamIds.length === 2 && teamIds.includes(serving)
      ? (teamIds.find(t => t !== serving) ?? null)
      : null
  const receiving = team(pass)
  const side = receiving && serving === receiving ? null : (receiving ?? other)
  fields.teamId = side
  const active = pass && side && (!receiving || receiving === side)
  const same = (e?: Event) => !!e && !!side && team(e) === side
  const person = (e?: Event) => (same(e) ? (e?.roster_entry_id ?? null) : null)
  let setter: Event | undefined, attacker: Event | undefined
  if (active) {
    fields.hasReception = true
    fields.receiverId = person(pass)
    const after = events[i + 1]
    if (same(after)) {
      if (set(after?.action_key)) {
        setter = after
        const hit = events[i + 2]
        if (same(hit) && attack(hit?.action_key)) attacker = hit
        else if (team(hit) && !same(hit)) fields.hasAttack = false
      } else if (attack(after?.action_key)) {
        fields.hasSet = false
        attacker = after
      }
    } else if (team(after)) {
      fields.hasSet = false
      fields.hasAttack = false
    }
  }
  if (setter) {
    fields.hasSet = true
    fields.setterId = person(setter)
    // Only the immediately following same-team attack suggests a target.
    fields.targetId = person(attacker)
  }
  if (attacker) {
    fields.hasAttack = true
    fields.attackerId = person(attacker)
  }
  return {
    fields,
    seconds: active ? seconds(pass, rally) : null,
    setterSeconds: seconds(setter, rally),
    attackSeconds: seconds(attacker, rally),
    setPoint: setter?.ball_3d?.court ?? setter?.route_start ?? null,
    attackPoint: attacker?.route_start ?? null,
    attackId: attacker?.id ?? null,
  }
}

type Entry = {
  rallyId: string
  setNumber: number
  ordinal: number
  winnerTeamId: string | null
  rally?: Rally
}
function combine(
  row: Entry,
  note: ScoutNote,
  matchId: string,
  chain: ReturnType<typeof firstPass>,
  sides: ReadonlyMap<string, string>,
): ScoutRow {
  const { rallyId, setNumber, ordinal, winnerTeamId } = row
  const { fields, ...clock } = chain
  const changedTeam = note.teamId !== undefined && note.teamId !== fields.teamId
  const inferred = changedTeam ? blank() : fields
  const values = { ...inferred }
  const sources = {} as ScoutRow['sources']
  for (const field of keys) {
    if (Object.hasOwn(note, field) && note[field] !== undefined) {
      Object.assign(values, { [field]: note[field] })
      sources[field] = 'manual'
    } else sources[field] = present(values[field]) ? 'machine' : 'unknown'
  }
  if (changedTeam) {
    clock.seconds = clock.setterSeconds = clock.attackSeconds = null
    clock.setPoint = clock.attackPoint = null
    clock.attackId = null
  }
  for (const field of ['receiverId', 'setterId', 'targetId', 'attackerId'] as const) {
    const id = values[field]
    if (id && sides.has(id) && sides.get(id) !== values.teamId) {
      values[field] = null
      sources[field] = 'unknown'
    }
  }
  values.lineup = values.lineup.map(id =>
    id && sides.has(id) && sides.get(id) !== values.teamId ? null : id,
  )
  const marked = (field: keyof ScoutFields) => sources[field] === 'manual' && present(values[field])
  const clear = (...names: (keyof ScoutFields)[]) => {
    for (const name of names) {
      Object.assign(values, { [name]: null })
      sources[name] = 'unknown'
    }
  }
  const deny = (name: 'hasSet' | 'hasAttack') => {
    values[name] = false
    sources[name] = 'manual'
  }
  if (values.hasReception === false) {
    clear('receiverId', 'quality')
    deny('hasSet')
    deny('hasAttack')
  } else if (
    note.hasReception === undefined &&
    (marked('receiverId') || marked('quality') || marked('receiveType'))
  ) {
    values.hasReception = true
    sources.hasReception = 'manual'
  }
  if (
    note.hasSet === undefined &&
    (marked('setterId') || marked('targetId') || marked('organization')) &&
    values.hasReception !== false
  ) {
    values.hasSet = true
    sources.hasSet = 'manual'
  }
  if (note.hasAttack === undefined && marked('attackerId') && values.hasReception !== false) {
    values.hasAttack = true
    sources.hasAttack = 'manual'
  }
  if (values.hasReception !== true) clock.seconds = null
  if (note.hasReception === null && sources.receiverId === 'machine') clear('receiverId')
  if (note.hasSet === null) {
    if (sources.setterId === 'machine') clear('setterId')
    if (sources.targetId === 'machine') clear('targetId')
    clock.setterSeconds = clock.setPoint = null
  }
  if (note.hasAttack === null && sources.attackerId === 'machine') {
    clear('attackerId')
    clock.attackSeconds = clock.attackPoint = clock.attackId = null
  }
  if (values.hasSet === false) {
    clear('setterId', 'targetId', 'organization')
    clock.setterSeconds = clock.setPoint = null
    // A direct attack on the second touch may have been recorded separately.
    // A predicted third touch after a rejected set no longer has support.
    if (
      fields.hasSet &&
      note.hasAttack === undefined &&
      !marked('attackerId') &&
      values.hasReception !== false
    ) {
      clear('hasAttack', 'attackerId', 'attackPosition', 'attackType', 'landing', 'result')
      clock.attackSeconds = clock.attackPoint = clock.attackId = null
    }
  }
  if (values.hasAttack === false) {
    clear('attackerId', 'attackPosition', 'attackType', 'landing', 'result')
    clock.attackSeconds = clock.attackPoint = clock.attackId = null
  }
  if (
    sources.targetId === 'machine' &&
    (values.hasAttack !== true || values.targetId !== values.attackerId)
  )
    clear('targetId')
  // Track merges sometimes attribute both touches to one player. Preserve the
  // set, but don't count it as a pass to the same player in any view.
  if (values.setterId && values.setterId === values.targetId) clear('targetId')
  const source = keys.some(k => sources[k] === 'manual')
    ? 'manual'
    : keys.some(k => sources[k] === 'machine')
      ? 'machine'
      : 'unknown'
  return {
    ...values,
    matchId,
    rallyId,
    setNumber,
    ordinal,
    winnerTeamId,
    ...clock,
    source,
    sources,
  }
}

export function scoutingRows(
  analytics: CoachMatchAnalytics | null,
  notes: Readonly<Record<string, ScoutNote>> = {},
  match?: Match | null,
): ScoutRow[] {
  const matchId = match?.id ?? analytics?.match.id
  if (!matchId) return []
  const data = analytics?.match.id === matchId ? analytics : null
  const teams = (match?.teams ?? data?.teams ?? []).map(t => t.id)
  const sides = new Map((data?.players ?? []).map(p => [p.roster_entry_id, p.team_id]))
  const all = new Map<string, Entry>()
  for (const r of data?.rallies ?? [])
    all.set(r.id, {
      rallyId: r.id,
      setNumber: r.set_number,
      ordinal: r.ordinal,
      winnerTeamId: r.scoring_team_id,
    })
  for (const r of match?.rallies ?? [])
    all.set(r.id, {
      rallyId: r.id,
      setNumber: r.display_set_number,
      ordinal: r.display_ordinal,
      winnerTeamId: r.scoring_team_id,
      rally: r,
    })
  const byRally = new Map<string, Event[]>()
  for (const event of data?.action_events ?? []) {
    const id = event.rally_id
    const row = all.get(id)
    if (!row)
      all.set(id, {
        rallyId: id,
        setNumber: event.set_number,
        ordinal: event.rally_ordinal,
        winnerTeamId: null,
      })
    const current = row?.rally?.submission.analysis?.id
    if (current && event.analysis_run_id && current !== event.analysis_run_id) continue
    const list = byRally.get(id) ?? []
    list.push(event)
    byRally.set(id, list)
  }
  return [...all.values()]
    .sort((a, b) => a.setNumber - b.setNumber || a.ordinal - b.ordinal)
    .map(row => {
      const events = byRally.get(row.rallyId) ?? []
      events.sort((a, b) => Number(a.anchor_time_us) - Number(b.anchor_time_us))
      const chain = firstPass(events, sides, teams, row.rally)
      return combine(row, notes[row.rallyId] ?? {}, matchId, chain, sides)
    })
}

/** Omitted fields match every value. Passing null explicitly selects unknowns. */
export function filterScouting(rows: readonly ScoutRow[], filter: ScoutFilter = {}) {
  const active = Object.keys(filter) as (keyof ScoutFilter)[]
  return rows.filter(r =>
    active.every(k => {
      const v = filter[k]
      if (v === undefined) return true
      if (k === 'targetSource') return r.sources.targetId === v
      if (k === 'lineup')
        return (
          Array.isArray(v) && r.lineup.length === v.length && r.lineup.every((id, i) => id === v[i])
        )
      return r[k] === v
    }),
  )
}

export function scoutingBreakdown(
  rows: readonly ScoutRow[],
  field: Exclude<keyof ScoutFields, 'lineup' | 'hasReception' | 'hasSet' | 'hasAttack'>,
) {
  const values = new Map<string, ScoutRow[]>()
  let known = 0
  for (const row of rows) {
    const value = row[field]
    if (!value) continue
    known++
    const list = values.get(value) ?? []
    list.push(row)
    values.set(value, list)
  }
  return {
    total: rows.length,
    known,
    unknown: rows.length - known,
    values: [...values.entries()]
      .map(([value, group]) => ({
        value,
        count: group.length,
        ratio: group.length / known,
        rows: group,
      }))
      .sort((a, b) => b.count - a.count),
  }
}

export function scoutingDistribution(rows: readonly ScoutRow[]): ScoutDistribution[] {
  const grouped = new Map<string, ScoutRow[]>()
  for (const r of rows) {
    if (!r.teamId || r.hasSet !== true) continue
    const key = JSON.stringify([r.teamId, r.setterId, r.organization, r.quality])
    const group = grouped.get(key) ?? []
    group.push(r)
    grouped.set(key, group)
  }
  return [...grouped.values()]
    .map(group => {
      const { teamId, setterId, organization, quality } = group[0]!
      const { total, known, unknown, values } = scoutingBreakdown(group, 'targetId')
      return {
        teamId: teamId!,
        setterId,
        organization,
        quality,
        total,
        known,
        unknown,
        rows: group,
        targets: values.map(({ value, ...stats }) => ({ targetId: value, ...stats })),
      }
    })
    .sort((a, b) => b.total - a.total)
}

export function scoutingPaths(rows: readonly ScoutRow[]) {
  const grouped = new Map<string, ScoutRow[]>()
  for (const r of rows) {
    if (!r.teamId || !r.receiverId || !r.setterId || !r.attackerId || !r.hasSet || !r.hasAttack)
      continue
    const key = JSON.stringify([r.teamId, r.receiverId, r.setterId, r.attackerId])
    const group = grouped.get(key) ?? []
    group.push(r)
    grouped.set(key, group)
  }
  return [...grouped.values()]
    .map(group => {
      const { teamId, receiverId, setterId, attackerId } = group[0]!
      return {
        teamId: teamId!,
        receiverId: receiverId!,
        setterId: setterId!,
        attackerId: attackerId!,
        count: group.length,
        rows: group,
      }
    })
    .sort((a, b) => b.count - a.count)
}
