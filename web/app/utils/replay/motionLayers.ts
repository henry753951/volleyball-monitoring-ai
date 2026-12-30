/** Optional per-rally media. Image points are source pixels. World points are metres. */
export interface MotionPerson {
  id: number | null
  sourceId: number
  box: number[]
  uv: number[][]
  xyz: number[][] | null
  foot: number[] | null
  ground: number[] | null
  height: number | null
  airborne: boolean
  /** Place, joints and height went through the engine's pass over the whole track. */
  steady?: boolean
  /** Where they are is remembered. For the 3D view only, nothing is measured on it. */
  held?: boolean
  action: string
  body: string
  detail: string
  skill: string
  prob: number
}
/** The film shows this person. While the lines of the court are not found the place on the floor
 * is remembered, and only then a remembered person has no `foot`: outline and joints are real. */
export const inPicture = (person: MotionPerson) => !person.held || !person.foot

/** Where a person stands in the picture: under the ankles when the court is not known. */
export function footOf({ foot, uv }: MotionPerson) {
  if (foot) return foot
  const [left, right] = [uv[15], uv[16]]
  return left && right ? [(left[0]! + right[0]!) / 2, Math.max(left[1]!, right[1]!)] : null
}

export interface MotionFrame {
  people: MotionPerson[]
  phase: string | null
  group: string | null
  /** Mono, never the pose provider's ball. */
  ball: number[] | null
}
export interface MotionMedia {
  version: 1
  runId: string
  sha256: string
  width: number
  height: number
  frames: MotionFrame[]
}
export const REEL_VIEWS = ['orbit', 'slow', 'video', 'follow', 'figure'] as const
export type ReelView = (typeof REEL_VIEWS)[number]
/** How a point is told again on the big screen. Those that are chosen follow one another. */
export const STAGE_REPLAYS = ['orbit', 'slow', 'figure'] as const
export type StageReplay = (typeof STAGE_REPLAYS)[number]
export type MotionScope = 'stage' | 'coach' | 'annotation'
export interface MotionOptions {
  view: 'video' | 'follow' | 'figure' | 'split' | 'window'
  reprise?: 'off' | 'slow' | 'orbit'
  /** How a reel shows its points. Each is played once, so there is one choice and not two. */
  reel?: ReelView
  autoOrbit?: boolean
  /** On the big screen, after a rally was played: none, or one after the other. */
  replays: readonly StageReplay[]
  skeleton: boolean
  projection: boolean
  info: boolean
  everyone: boolean
  smooth: boolean
  angle: number
  zoom: boolean
  masks: boolean
  parts: boolean
  maskNet?: boolean
  maskCourt?: boolean
  maskBall?: boolean
  motionBoxes?: boolean
  trackIds?: boolean
  action?: boolean
  confidence?: boolean
  body?: boolean
  lift?: boolean
  groundXY?: boolean
  group?: boolean
  phase?: boolean
  ballHeight?: boolean
  ballXYZ?: boolean
  joints3d?: boolean
  rate: number
}
export const motionDefaults: MotionOptions = {
  view: 'video',
  autoOrbit: true,
  replays: ['orbit'],
  reel: 'orbit',
  skeleton: false,
  projection: false,
  info: false,
  everyone: false,
  smooth: true,
  angle: 0,
  zoom: false,
  masks: false,
  parts: false,
  maskNet: false,
  maskCourt: false,
  maskBall: false,
  motionBoxes: false,
  trackIds: false,
  action: false,
  confidence: false,
  body: false,
  lift: false,
  groundXY: false,
  group: false,
  phase: false,
  ballHeight: false,
  ballXYZ: false,
  joints3d: false,
  rate: 0.4,
}
export const coachDefaults: MotionOptions = {
  ...motionDefaults,
  replays: [],
  autoOrbit: true,
  reprise: 'off',
}
/** Source-space graphics are valid only while the original camera fills the picture. */
export function showsOriginalView(view: MotionOptions['view'], ready: boolean, replaying: boolean) {
  return !replaying && (!ready || view === 'video' || view === 'window')
}

/** The settings while a reel runs: a highlight begins on the film, and a view stays to the end. */
export function reelMotion(o: MotionOptions): MotionOptions {
  const { reel = 'orbit' } = o
  return reel === 'orbit' || reel === 'slow'
    ? { ...o, view: 'video', replays: [reel] }
    : { ...o, view: reel, replays: [] }
}

export function needsSegments(o: MotionOptions) {
  return (
    (o.view === 'video' || o.view === 'window') &&
    !!(o.masks || o.maskNet || o.maskCourt || o.maskBall)
  )
}
export function motionEnabled(o: MotionOptions) {
  return !!(
    o.view !== 'video' ||
    o.skeleton ||
    o.projection ||
    o.info ||
    needsSegments(o) ||
    o.motionBoxes ||
    o.trackIds ||
    o.action ||
    o.confidence ||
    o.body ||
    o.lift ||
    o.groundXY ||
    o.group ||
    o.phase ||
    o.ballHeight ||
    o.ballXYZ ||
    o.joints3d
  )
}
export function motionFocus(
  hits: readonly { frame: number; trackId: number | null }[],
  frame: number,
  locked?: number | null,
) {
  if (locked != null) return locked
  let distance = Infinity,
    id: number | null = null
  for (const hit of hits) {
    const delta = Math.abs(hit.frame - frame)
    if (hit.trackId !== null && delta < distance) {
      distance = delta
      id = hit.trackId
    }
  }
  return id
}
export function motionPerson(frames: readonly MotionFrame[], frame: number, id: number | null) {
  if (id === null) return null
  const people = frames[frame]?.people
  if (!people) return null
  const direct = people.find(p => p.id === id)
  if (direct) {
    // Suppress an isolated association across the court. Keep real transfers
    // and sustained reassignments, and never borrow another known identity.
    const cx = (q: MotionPerson) => (q.box[0]! + q.box[2]!) * 0.5
    const height = Math.max(1, direct.box[3]! - direct.box[1]!)
    for (const [left, right] of [
      [1, 1],
      [2, 1],
      [1, 2],
    ] as const) {
      const a = frames[frame - left]?.people.find(q => q.id === id)
      const b = frames[frame + right]?.people.find(q => q.id === id)
      if (!a || !b || a.sourceId !== b.sourceId) continue
      const limit = Math.max(height, a.box[3]! - a.box[1]!, b.box[3]! - b.box[1]!)
      if (Math.abs(cx(a) - cx(b)) > 0.55 * limit || Math.abs(cx(direct) - cx(a)) < 1.15 * limit)
        continue
      return (
        people.find(
          q => q.sourceId === a.sourceId && q.id === null && Math.abs(cx(q) - cx(a)) < 0.6 * limit,
        ) ?? null
      )
    }
    return direct
  }
  // Only bridge short gaps in the frame-to-frame match. Never override a different assignment.
  for (let n = 1; n <= 4; n++)
    for (const f of [frame - n, frame + n]) {
      const neighbour = frames[f]?.people.find(p => p.id === id)
      if (!neighbour) continue
      const same = people.find(p => p.id === null && p.sourceId === neighbour.sourceId)
      if (same) return same
    }
  return null
}
export function smoothedPerson(frames: MotionFrame[], frame: number, p: MotionPerson) {
  const neighbours = [p]
  for (const direction of [-1, 1]) {
    for (let i = 1; i <= 2; i++) {
      const found = frames[frame + i * direction]?.people.find(q => q.sourceId === p.sourceId)
      if (!found || (p.id !== null && found.id !== null && p.id !== found.id)) break
      neighbours.push(found)
    }
  }
  const average = (base: number[], get: (q: MotionPerson) => number[] | null | undefined) =>
    base.map((x, i) => {
      let total = 2 * x,
        weight = 2
      for (const other of neighbours.slice(1)) {
        const c = get(other)?.[i]
        if (c != null) {
          total += c
          weight++
        }
      }
      return total / weight
    })
  return {
    ...p,
    box: average(p.box, q => q.box),
    foot: p.foot && average(p.foot, q => q.foot),
    ground: p.ground && average(p.ground, q => q.ground),
    uv: p.uv.map((uv, i) => average(uv, q => q.uv[i])),
    xyz: p.xyz?.map((xyz, i) => average(xyz, q => q.xyz?.[i])) ?? null,
  }
}
const terms: Record<string, string> = {
  ready: '預備',
  stand: '站立',
  walk: '走動',
  run: '跑動',
  'side-step': '側移',
  backwards: '後退',
  'run-up': '助跑',
  spike: '扣球',
  'fake jump': '假跳',
  block: '攔網',
  'serve reception': '接發球',
  dig: '救球',
  dive: '撲救',
  'free ball': '處理球',
  set: '舉球',
  'jump set': '跳舉',
  'on the floor': '倒地',
  'gets up': '起身',
  toss: '拋球',
  serve: '發球',
  jump: '跳躍',
  'goes down': '下降',
  'holds the ball': '持球',
  'serve run-up': '發球助跑',
  receive: '接球',
  dead: '死球',
  'off the body': '碰身',
  pass: '一傳',
  winpoint: '得分',
  standing: '站立',
  moving: '移動',
  jumping: '跳躍',
  grounded: '倒地',
  waiting: '等待',
  setting: '舉球',
  digging: '接救球',
  falling: '倒地',
  spiking: '扣球',
  blocking: '攔網',
  receiving: '接球',
  none: '無',
}
export function motionTerm(term: string | null): string {
  if (!term) return '—'
  if (term.startsWith('left ')) return '左隊' + motionTerm(term.slice(5))
  if (term.startsWith('right ')) return '右隊' + motionTerm(term.slice(6))
  return terms[term] ?? term
}

export interface MotionPanel {
  kind: 'group' | 'ball' | 'player'
  rows: [string, string][]
}
// Centre on the displayed frame. Isolated predictions are common even inside a single flight.
export function stableBallSample(frames: readonly MotionFrame[], index: number) {
  const current = frames[index]
  if (!current) return undefined
  const start = Math.max(0, index - 5),
    end = Math.min(frames.length, index + 6)
  const votes = new Map<string, number>()
  for (let at = start; at < end; at++) {
    const name = frames[at]?.phase
    if (name && name !== 'dead') votes.set(name, (votes.get(name) ?? 0) + 1)
  }
  const phase = Array.from(votes).find(([, n]) => n > (end - start) / 2)?.[0] ?? null
  return current.phase === phase ? current : { ...current, phase }
}

/** A broadcast carries only the most specific fact once. Raw observations
 * remain available in the inspector, independent of the chosen camera. */
export function motionPanels(
  fr: MotionFrame,
  p: MotionPerson | null,
  o: MotionOptions,
  showBall: boolean,
  jersey?: string | null,
) {
  const panels: MotionPanel[] = []
  const useful = (term: string | null) =>
    term &&
    !['none', 'unknown', 'waiting', 'moving', 'standing'].includes(term) &&
    !/[a-z]/i.test(motionTerm(term))
      ? motionTerm(term)
      : ''
  const group = o.info || o.group ? useful(fr.group) : ''
  const phase = o.info || o.phase ? useful(fr.phase) : ''
  if (group) panels.push({ kind: 'group', rows: [['', group]] })
  const ball: MotionPanel['rows'] = []
  if (phase && !group.endsWith(phase)) ball.push(['', phase])
  const height = fr.ball?.[2]
  if (
    (o.ballHeight || o.ballXYZ || (o.info && showBall)) &&
    height != null &&
    Number.isFinite(height) &&
    height >= 0
  )
    ball.push(['球高', height.toFixed(1) + ' m'])
  if (ball.length) panels.push({ kind: 'ball', rows: ball })
  if (!p) return panels
  const player: MotionPanel['rows'] = []
  const action = o.action || o.info ? useful(p.skill) || useful(p.detail) || useful(p.action) : ''
  const pose = o.body || o.info ? useful(p.body) : ''
  const label = action || pose
  const lifting = (o.info || o.lift) && p.height != null && p.height >= 0.04
  if (label && label !== phase && !group.endsWith(label) && !(lifting && label === '跳躍'))
    player.push([jersey ? '#' + jersey : '', label])
  if (lifting)
    player.push([
      (!player.length && jersey ? '#' + jersey + ' ' : '') + '離地',
      Math.round(p.height! * 100) + ' cm',
    ])
  if (player.length) panels.push({ kind: 'player', rows: player })
  return panels
}
/** The score is authoritative. Anonymous movements and predicted winners are
 * still available for inspection, but have no subject on a public display. */
export function programmeBall(panels: MotionPanel[]) {
  const ball = panels.find(p => p.kind === 'ball')
  const rows = ball?.rows.filter(([, value]) => value !== '死球' && !value.includes('得分')) ?? []
  // The state of the ball is measured, what a team does is a guess: the guess only adds whose it is.
  const group = panels.find(p => p.kind === 'group')?.rows[0]
  if (!group || /得分|死球/.test(group[1])) return rows
  const state = rows.findIndex(([label]) => !label)
  const side = /^[左右]隊/.exec(group[1])?.[0]
  if (state < 0) rows.unshift(group)
  else if (side) rows[state] = ['', side + rows[state]![1]]
  return rows
}
export function programmePanels(
  panels: MotionPanel[],
  ballOnCourt: boolean,
  announcing: boolean,
  scope: MotionScope = 'stage',
) {
  const result: MotionPanel[] = []
  if (!ballOnCourt) {
    const rows = programmeBall(panels)
    if (rows.length) result.push({ kind: 'ball', rows })
  }
  const player = panels.find(p => p.kind === 'player')
  if (!announcing && player && scope !== 'stage') result.push(player)
  return result
}
// Freeze the detail at contact. A single event label stays attached to the
// hitter even when the per-frame classifier changes during the follow-through.
export function contactDetail(
  frames: MotionFrame[],
  at: number,
  track: number,
  opts: MotionOptions,
  label: string,
  called: boolean,
) {
  const fallback = called ? undefined : label
  if (!frames[at] || !(opts.info || opts.lift || opts.action || opts.body)) return fallback
  const person = motionPerson(frames, at, track)
  if (!person) return fallback
  if (
    (opts.info || opts.lift) &&
    person.height != null &&
    Number.isFinite(person.height) &&
    person.height >= 0.04
  ) {
    const height = '離地 ' + Math.round(person.height * 100) + ' cm'
    return fallback ? fallback + ' · ' + height : height
  }
  if (called || label !== '擊球') return fallback
  const detail = motionPanels(frames[at], person, opts, false).find(p => p.kind === 'player')
    ?.rows[0]?.[1]
  return detail && !/移|走|跑|站|得分|死球/.test(detail) ? detail : fallback
}

export function monoTrail(frames: MotionFrame[], frame: number) {
  const trail: number[][] = []
  for (let i = frame; i >= Math.max(0, frame - 12); i--) {
    const ball = frames[i]?.ball
    if (!ball) break
    trail.unshift(ball)
  }
  return trail
}
