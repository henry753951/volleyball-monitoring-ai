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
  action: string
  body: string
  detail: string
  skill: string
  prob: number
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
export type MotionScope = 'stage' | 'coach' | 'annotation'
export interface MotionOptions {
  view: 'video' | 'follow' | 'figure' | 'split'
  autoHighlight: boolean
  skeleton: boolean
  projection: boolean
  info: boolean
  everyone: boolean
  smooth: boolean
  angle: number
  zoom: boolean
  masks: boolean
  parts: boolean
  rate: number
}
export const motionDefaults: MotionOptions = {
  view: 'video',
  autoHighlight: true,
  skeleton: false,
  projection: false,
  info: false,
  everyone: false,
  smooth: true,
  angle: 0,
  zoom: false,
  masks: false,
  parts: false,
  rate: 0.4,
}
export const motionPresets = {
  關閉: motionDefaults,
  對外: { ...motionDefaults, view: 'follow' },
  教練: { ...motionDefaults, skeleton: true, projection: true },
  技術: {
    ...motionDefaults,
    skeleton: true,
    projection: true,
    info: true,
    everyone: true,
    smooth: false,
  },
} satisfies Record<string, MotionOptions>
export function motionEnabled(o: MotionOptions) {
  return o.view !== 'video' || o.skeleton || o.projection || o.info || o.masks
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
  if (direct) return direct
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
export function monoTrail(frames: MotionFrame[], frame: number) {
  const trail: number[][] = []
  for (let i = frame; i >= Math.max(0, frame - 12); i--) {
    const ball = frames[i]?.ball
    if (!ball) break
    trail.unshift(ball)
  }
  return trail
}
