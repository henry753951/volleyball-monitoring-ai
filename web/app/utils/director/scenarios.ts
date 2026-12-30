import { parseReplayLayers, type ReplayLayers } from '~/composables/replay/useReplayLayers'
import { stageMotion } from '~/composables/stage/useStageRemote'
import type { StageLayers, StageSwitch } from '~/lib/stage/stageLink'
import { coachMotion, coachViews } from '../replay/coachLayers'
import {
  coachDefaults,
  motionDefaults,
  type MotionOptions,
  type ReelView,
  type MotionScope,
  type StageReplay,
} from '../replay/motionLayers'
import {
  motionDetailSettings,
  motionSwitches,
  toggleMotion,
  type MotionSwitch,
} from '../replay/motionSwitches'

/** Everything that decides how a rally looks and plays. Each page uses the parts it has. */
export interface Look {
  layers: ReplayLayers
  motion: MotionOptions
}
/** The first pass on the big screen. */
export const directorViews = [
  { value: 'video', label: '原片' },
  { value: 'follow', label: '跟拍' },
  { value: 'figure', label: '虛擬球員' },
] as const
/** A reel plays every point once: told as a highlight, or shown whole from one place. */
export const reelViews = [
  { value: 'orbit', label: '精華，3D 環繞' },
  { value: 'slow', label: '精華，慢動作' },
  ...directorViews,
] as const satisfies readonly { value: ReelView; label: string }[]
/** On the big screen, in the order in which they follow the first pass. */
export const stageReplays = [
  { value: 'orbit', label: '轉 3D' },
  { value: 'slow', label: '慢動作' },
  { value: 'figure', label: '全虛擬' },
] as const satisfies readonly { value: StageReplay; label: string }[]
/** 「轉 3D、慢動作」 */
export const replayWords = (replays: readonly StageReplay[]) =>
  stageReplays
    .filter(item => replays.includes(item.value))
    .map(item => item.label)
    .join('、') || '不重播'
/** The coach page has one replay, or none. */
export type Replay = 'off' | 'slow' | 'orbit'
export const replayChoices = [
  { value: 'off', label: '不重播' },
  { value: 'slow', label: '慢動作' },
  { value: 'orbit', label: '3D' },
] as const satisfies readonly { value: Replay; label: string }[]
export const replayRates = [0.25, 0.4, 0.5, 1] as const

type LayerKey = StageSwitch | 'actions' | 'map' | 'allNames'
export type LookKey = Exclude<LayerKey, 'on'> | Exclude<MotionSwitch, 'zoom'>
interface LookPart {
  key: LookKey
  label: string
  group: '畫面' | keyof typeof motionSwitches
  layer: boolean
}

/** Every switch once, with the pages that can draw it. */
const layerParts: readonly { key: Exclude<LayerKey, 'on'>; label: string; on: MotionScope[] }[] = [
  { key: 'court', label: '3D 小球場', on: ['stage'] },
  { key: 'courtTurn', label: '鏡頭跟球', on: ['stage'] },
  { key: 'map', label: '小球場', on: ['coach'] },
  { key: 'names', label: '姓名', on: ['stage', 'coach'] },
  { key: 'speed', label: '球速', on: ['stage', 'coach'] },
  { key: 'ball', label: '球的軌跡', on: ['stage', 'coach'] },
  { key: 'actions', label: '擊球名稱', on: ['coach'] },
  { key: 'lines', label: '場地線', on: ['stage', 'coach'] },
  { key: 'boxes', label: '球員框', on: ['stage', 'coach'] },
  { key: 'allNames', label: '全隊姓名', on: ['coach'] },
]
const motionParts: readonly LookPart[] = (
  Object.keys(motionSwitches) as (keyof typeof motionSwitches)[]
).flatMap(group =>
  motionSwitches[group].map(([key, label]) => ({ key, label, group, layer: false })),
)

const partsFor = (scope: MotionScope): readonly LookPart[] => [
  ...layerParts
    .filter(part => part.on.includes(scope))
    .map(({ key, label }): LookPart => ({ key, label, group: '畫面', layer: true })),
  ...motionParts,
]
const partsOf: Record<MotionScope, readonly LookPart[]> = {
  stage: partsFor('stage'),
  coach: partsFor('coach'),
  annotation: partsFor('annotation'),
}
export const lookParts = (scope: MotionScope) => partsOf[scope]

/** Where to look for a result, in a few words, for whoever has a finger on its switch. */
export const lookHints: Record<LookKey, string> = {
  court: '角落的立體球場，球照實際路線飛',
  courtTurn: '小球場的鏡頭跟著球繞到那一側',
  map: '角落的平面球場',
  names: '擊球和得分時寫出背號姓名',
  speed: '發球寫在下方角落，殺球寫在字旁邊',
  ball: '球後面的黃線',
  actions: '擊球時在球旁邊寫是什麼球',
  lines: 'AI 找到的場地線，疊在地板上',
  boxes: '每個人外面的隊色框',
  allNames: '每個人頭上的名字',
  skeleton: '擊球的人身上的骨架',
  projection: '擊球的人腳下的圈',
  everyone: '骨架和腳下的圈畫在每個人身上',
  action: '擊球的字改成更細的動作',
  body: '擊球的字加上身體姿勢',
  lift: '擊球的字加上跳多高',
  motionBoxes: '骨架外面的框',
  smooth: '骨架和框不抖動',
  ballHeight: '小球場下方寫球離地幾公尺',
  phase: '小球場下方寫舉球、殺球、落地',
  group: '小球場下方寫是哪一隊在做',
  masks: '沿著每個人的身體描邊',
  parts: '身體每一段一個顏色',
  maskBall: '沿著球描邊',
  maskNet: '沿著球網描邊',
  maskCourt: '看得到的地板淡淡上色，人不蓋住',
}
/** What a result is drawn on, so that it can be seen without all the others. */
const drawnOn: Partial<Record<LookKey, readonly LookKey[]>> = {
  courtTurn: ['court', 'ball'],
  ballHeight: ['court', 'ball'],
  phase: ['court', 'ball'],
  group: ['court', 'ball'],
  smooth: ['skeleton', 'everyone'],
  everyone: ['skeleton', 'projection'],
  parts: ['masks'],
}
/** The look with one result alone. */
export function soloLook(look: Look, key: LookKey, scope: MotionScope): Look {
  const kept = [key, ...(drawnOn[key] ?? [])]
  const solo: Look = {
    // The preview is small, so the court is as large as it gets.
    layers: { ...look.layers, on: true, courtSize: 'large' },
    motion: { ...look.motion },
  }
  for (const part of partsOf[scope])
    Object.assign(part.layer ? solo.layers : solo.motion, { [part.key]: kept.includes(part.key) })
  return solo
}

/** Where things stand on the big screen. A scenario leaves them as they are. */
export const lookPlaces = [
  {
    key: 'courtSize',
    label: '小球場大小',
    options: [
      { value: 'small', label: '小' },
      { value: 'medium', label: '中' },
      { value: 'large', label: '大' },
    ],
  },
  {
    key: 'courtPlace',
    label: '小球場位置',
    options: [
      { value: 'top', label: '上' },
      { value: 'bottom', label: '下' },
    ],
  },
  {
    key: 'speedPlace',
    label: '發球球速位置',
    options: [
      { value: 'middle', label: '中' },
      { value: 'bottom', label: '下' },
    ],
  },
  {
    key: 'reelHits',
    label: '精華標示',
    options: [
      { value: 'deciding', label: '得分' },
      { value: 'all', label: '每次' },
      { value: 'none', label: '不標' },
    ],
  },
] as const satisfies readonly {
  key: keyof StageLayers
  label: string
  options: readonly { value: string; label: string }[]
}[]

/*
 * The three scenarios. This is the only place that says what they show.
 */
export const scenarioNames = ['轉播', '教練', '技術'] as const
export type ScenarioName = (typeof scenarioNames)[number]
export const OWN = '我的'
export type LookName = ScenarioName | typeof OWN
const scenarios: Record<
  ScenarioName,
  { shows: readonly LookKey[]; replays: readonly StageReplay[]; rate: (typeof replayRates)[number] }
> = {
  轉播: {
    shows: [
      'ball',
      'names',
      'speed',
      'court',
      'courtTurn',
      'map',
      'actions',
      'ballHeight',
      'smooth',
    ],
    replays: ['orbit'],
    rate: 0.4,
  },
  教練: {
    shows: [
      'ball',
      'names',
      'speed',
      'court',
      'courtTurn',
      'map',
      'actions',
      'ballHeight',
      'skeleton',
      'projection',
      'smooth',
    ],
    replays: ['slow'],
    rate: 0.4,
  },
  技術: {
    // Everything the analysis knows. `motionBoxes` draws the same boxes as `boxes`, and the floor
    // (`maskCourt`) covers the picture and tells nothing: it is there for whoever asks for it.
    shows: [
      ...layerParts.map(part => part.key),
      ...motionParts
        .map(part => part.key)
        .filter(key => key !== 'motionBoxes' && key !== 'maskCourt'),
    ],
    replays: ['orbit'],
    rate: 0.25,
  },
}

export function lookReplays({ motion }: Look, scope: MotionScope): readonly StageReplay[] {
  if (scope !== 'coach') return motion.replays
  const { reprise } = motion
  return reprise === 'slow' || reprise === 'orbit' ? [reprise] : []
}
export function withReplays(look: Look, replays: readonly StageReplay[], scope: MotionScope): Look {
  const kept = stageReplays.map(item => item.value).filter(value => replays.includes(value))
  const [first] = kept
  const change: Partial<MotionOptions> =
    scope === 'coach'
      ? { reprise: first === 'slow' || first === 'orbit' ? first : 'off' }
      : { replays: kept }
  return { ...look, motion: { ...look.motion, ...change } }
}
export const lookShows = (look: Look, part: Pick<LookPart, 'key' | 'layer'>) =>
  part.layer
    ? look.layers[part.key as Exclude<LayerKey, 'on'>]
    : !!look.motion[part.key as MotionSwitch]

/** One switch, with those that depend on it. */
export function toggleLook(look: Look, key: LookKey, scope: MotionScope): Look {
  if (!partsOf[scope].find(part => part.key === key)?.layer)
    return { ...look, motion: toggleMotion(look.motion, key as MotionSwitch) }
  const layer = key as Exclude<LayerKey, 'on'>
  const layers = { ...look.layers, [layer]: !look.layers[layer] }
  if (layer === 'allNames' && layers.allNames) layers.names = true
  if (!layers.names) layers.allNames = false
  return { ...look, layers }
}

/** The whole scenario at once: first pass, replay, layers and marks. */
export function scenarioLook(name: ScenarioName, scope: MotionScope, now: Look): Look {
  const { shows, replays, rate } = scenarios[name]
  const layers = { ...now.layers, on: true }
  for (const { key } of layerParts) layers[key] = shows.includes(key)
  const motion: MotionOptions = {
    ...(scope === 'coach' ? coachDefaults : motionDefaults),
    // Reels are chosen for themselves; no scenario speaks of them.
    ...(now.motion.reel ? { reel: now.motion.reel } : {}),
    rate,
  }
  for (const { key } of motionParts)
    Object.assign(motion, { [key]: (shows as readonly string[]).includes(key) })
  return withReplays({ layers, motion }, replays, scope)
}

/** Stored settings of any age, as the switches show them. */
export function readLook(value: { layers?: unknown; motion?: unknown }, scope: MotionScope): Look {
  const raw = (
    value.motion && typeof value.motion === 'object' ? value.motion : {}
  ) as MotionOptions
  return {
    layers: parseReplayLayers(value.layers),
    motion: scope === 'coach' ? coachMotion(raw) : motionDetailSettings(stageMotion(raw)),
  }
}
export function savedLook(text: string, scope: MotionScope): Look | null {
  try {
    const value = JSON.parse(text)
    if (!value?.layers || !value.motion || typeof value.motion !== 'object') return null
    const look = readLook(value, scope)
    return { ...look, layers: { ...look.layers, on: true } }
  } catch {
    return null
  }
}

export interface LookChange {
  key: string
  label: string
  on: boolean
}
/** How the first pass of a rally is called on the desk. */
export const firstPass = (look: Look) =>
  directorViews.find(item => item.value === (look.layers.on ? viewOf(look) : 'video'))!.label
const viewOf = ({ motion }: Look) => (motion.view === 'split' ? 'figure' : motion.view)
/** What a scenario decides and is different, in the words of the switches. */
export function lookChanges(from: Look, to: Look, scope: MotionScope): LookChange[] {
  const changes: LookChange[] = partsOf[scope].flatMap(part => {
    const on = lookShows(to, part)
    return on === lookShows(from, part) ? [] : [{ key: part.key, label: part.label, on }]
  })
  if (scope === 'annotation') return changes
  const view = viewOf(to)
  if (view !== viewOf(from))
    changes.push({
      key: 'view',
      label:
        scope === 'coach'
          ? coachViews[view]
          : directorViews.find(item => item.value === view)!.label,
      on: true,
    })
  const replays = lookReplays(to, scope)
  if (String(replays) !== String(lookReplays(from, scope)))
    changes.push({
      key: 'replay',
      label: replays.length ? `重播：${replayWords(replays)}` : '重播',
      on: replays.length > 0,
    })
  const reelOf = ({ motion }: Look) => motion.reel ?? 'orbit'
  if (scope === 'stage' && reelOf(to) !== reelOf(from))
    changes.push({
      key: 'reel',
      label: `集錦${reelViews.find(item => item.value === reelOf(to))!.label}`,
      on: true,
    })
  if (scope === 'stage' && replays.length > 0 && to.motion.rate !== from.motion.rate)
    changes.push({ key: 'rate', label: `${to.motion.rate}×`, on: true })
  return changes
}
export const isScenario = (look: Look, name: ScenarioName, scope: MotionScope) =>
  lookChanges(look, scenarioLook(name, scope, look), scope).length === 0
/** The scenario with the fewest differences. Settings from before the scenarios have no name. */
export function nearestScenario(look: Look, scope: MotionScope): ScenarioName {
  // The old presets were only marks, so the marks tell more than the rest.
  const marks = new Set<string>(motionParts.map(part => part.key))
  const far = (name: ScenarioName) =>
    lookChanges(look, scenarioLook(name, scope, look), scope).reduce(
      (sum, change) => sum + (marks.has(change.key) ? 2 : 1),
      0,
    )
  return scenarioNames.reduce((best, name) => (far(name) < far(best) ? name : best))
}
/** Also the places and the camera, which belong to no scenario. */
export function sameLook(a: Look, b: Look) {
  const same = <T extends object>(x: T, y: T) =>
    [...new Set([...Object.keys(x), ...Object.keys(y)])].every(
      key => String(x[key as keyof T]) === String(y[key as keyof T]),
    )
  return same(a.layers, b.layers) && same(a.motion, b.motion)
}
