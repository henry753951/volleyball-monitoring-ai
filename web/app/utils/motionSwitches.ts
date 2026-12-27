import {
  motionSegments,
  showsOriginalView,
  type MotionOptions,
  type MotionScope,
} from './motionLayers'
export const motionSwitches = {
  球員: [
    ['motionBoxes', '逐幀人物框'],
    ['skeleton', '骨架'],
    ['projection', '地面投影'],
    ['action', '個人動作'],
    ['body', '身體姿態'],
    ['lift', '離地高度'],
  ],
  數據: [
    ['group', '兩隊動作'],
    ['phase', '球況'],
    ['ballHeight', '球高'],
  ],
  分割: [
    ['masks', '球員輪廓'],
    ['parts', '身體分區'],
    ['maskCourt', '球場遮罩'],
    ['maskNet', '球網遮罩'],
    ['maskBall', '球輪廓'],
  ],
} as const
export type MotionSwitch =
  | (typeof motionSwitches)[keyof typeof motionSwitches][number][0]
  | 'everyone'
  | 'smooth'
  | 'zoom'
export function toggleMotion(current: MotionOptions, key: MotionSwitch) {
  const motion = { ...current, [key]: !current[key] }
  if (key === 'parts' && motion.parts) motion.masks = true
  if (!motion.masks) motion.parts = false
  return motion
}

export function allowsMotionOption(o: MotionOptions, scope: MotionScope, key: MotionSwitch) {
  const original = showsOriginalView(o.view, true, false)
  if (key === 'everyone' || motionSwitches.分割.some(([k]) => k === key)) return original
  if (key === 'zoom') return o.view !== 'video'
  if (o.view !== 'figure' && o.view !== 'split') return true
  if (key === 'motionBoxes') return false
  return scope !== 'coach' || !!o.closeView || !['projection', 'skeleton', 'smooth'].includes(key)
}

export function motionDetailSettings(o: MotionOptions, scope: MotionScope) {
  const m = motionSegments(o, scope)
  return {
    ...o,
    individualMasks: true,
    maskCourt: m.court,
    maskNet: m.net,
    maskBall: m.ball,
    ...(o.info
      ? {
          info: false,
          group: true,
          phase: true,
          action: true,
          confidence: true,
          lift: true,
          body: true,
          ballHeight: true,
        }
      : {}),
  }
}
