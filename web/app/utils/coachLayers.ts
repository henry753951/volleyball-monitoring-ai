import {
  DEFAULT_REPLAY_LAYERS,
  parseReplayLayers,
  type ReplayLayers,
} from '../composables/useReplayLayers'
import { motionDetailSettings } from './motionSwitches'
import { coachDefaults, motionDefaults, type MotionOptions } from './motionLayers'

export interface CoachLayers {
  layers: ReplayLayers
  motion: MotionOptions
}
export const coachViews = { video: '實拍', follow: '跟拍', figure: '3D', window: '小窗' }
export type CoachView = keyof typeof coachViews
export const layerProfiles = ['轉播', '教練', '技術'] as const
export type LayerProfile = (typeof layerProfiles)[number]
export function coachProfile(name: LayerProfile): CoachLayers {
  const layers = { ...DEFAULT_REPLAY_LAYERS }
  const motion = { ...coachDefaults }
  if (name === '教練') {
    Object.assign(motion, { skeleton: true, projection: true, lift: true, action: true })
    layers.map = true
  } else if (name === '技術') {
    Object.assign(motion, {
      smooth: false,
      skeleton: true,
      everyone: true,
      projection: true,
      phase: true,
      group: true,
      ballHeight: true,
      lift: true,
      action: true,
    })
    Object.assign(layers, { lines: true, names: false, actions: false, speed: false })
  }
  return { layers, motion }
}

/** Keep old coach settings readable, without inheriting stage-only autoplay. */
export function coachMotion(raw: Partial<MotionOptions>): MotionOptions {
  const motion = { ...coachDefaults }
  for (const key of Object.keys(motion) as (keyof MotionOptions)[]) {
    if (typeof motion[key] === 'boolean' && typeof raw[key] === 'boolean')
      Object.assign(motion, { [key]: raw[key] })
  }
  motion.reprise = raw.reprise === 'orbit' || raw.reprise === 'slow' ? raw.reprise : 'off'
  motion.view =
    raw.view === 'window'
      ? 'window'
      : raw.view === 'split' || raw.view === 'figure'
        ? 'figure'
        : raw.view === 'follow'
          ? 'follow'
          : 'video'
  motion.angle =
    typeof raw.angle === 'number' && Number.isFinite(raw.angle)
      ? Math.max(-180, Math.min(180, raw.angle))
      : 0
  if (motion.info) Object.assign(motion, motionDetailSettings(motion, 'coach'))
  motion.ballHeight = !!(motion.ballHeight || motion.ballXYZ)
  motion.trackIds = motion.groundXY = motion.ballXYZ = motion.joints3d = motion.confidence = false
  motion.autoHighlight = false
  return motion
}
export function savedCoachProfile(raw: unknown): CoachLayers | null {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('layers' in raw) ||
    !('motion' in raw) ||
    !raw.motion ||
    typeof raw.motion !== 'object'
  )
    return null
  return { layers: { ...parseReplayLayers(raw.layers), on: true }, motion: coachMotion(raw.motion) }
}

export const analysisSwitches = [
  ['ball', '球路'],
  ['actions', '擊球事件'],
  ['speed', '球速'],
  ['lines', '場線'],
  ['boxes', '球員框'],
  ['map', '小球場'],
  ['names', '姓名與背號'],
  ['allNames', '全隊姓名'],
] as const
export function sameProfile(a: CoachLayers, b: CoachLayers) {
  return (
    analysisSwitches.every(([key]) => a.layers[key] === b.layers[key]) &&
    (Object.keys(motionDefaults) as (keyof MotionOptions)[]).every(
      k => ['view', 'angle', 'zoom', 'individualMasks'].includes(k) || a.motion[k] === b.motion[k],
    )
  )
}
