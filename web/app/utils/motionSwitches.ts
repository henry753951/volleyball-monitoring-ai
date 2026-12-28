import {
  motionSegments,
  showsOriginalView,
  type MotionOptions,
  type MotionScope,
} from './motionLayers'
export const motionSwitches = {
  球員: [
    ['skeleton', '骨架'],
    ['projection', '腳下位置'],
    ['everyone', '標記全員'],
    ['action', '動作'],
    ['body', '姿勢'],
    ['lift', '離地高度'],
    ['motionBoxes', '逐幀人物框'],
    ['smooth', '減少抖動'],
  ],
  數據: [
    ['ballHeight', '球高'],
    ['phase', '球況'],
    ['group', '兩隊動作'],
  ],
  輪廓: [
    ['masks', '球員'],
    ['parts', '身體分區'],
    ['maskBall', '球'],
    ['maskNet', '球網'],
    ['maskCourt', '球場'],
  ],
} as const
export type MotionSwitch = (typeof motionSwitches)[keyof typeof motionSwitches][number][0] | 'zoom'
export function toggleMotion(current: MotionOptions, key: MotionSwitch) {
  const motion = { ...current, [key]: !current[key] }
  if (key === 'parts' && motion.parts) motion.masks = true
  if (!motion.masks) motion.parts = false
  return motion
}

export function allowsMotionOption(o: MotionOptions, scope: MotionScope, key: MotionSwitch) {
  const original = showsOriginalView(o.view, true, false)
  if (key === 'everyone' || motionSwitches.輪廓.some(([k]) => k === key)) return original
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
