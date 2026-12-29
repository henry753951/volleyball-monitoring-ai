import { motionDetailSettings } from './motionSwitches'
import { coachDefaults, type MotionOptions } from './motionLayers'

export const coachViews = { video: '實拍', follow: '跟拍', figure: '3D', window: '小窗' }
export type CoachView = keyof typeof coachViews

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
