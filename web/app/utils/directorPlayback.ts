import type { StageScene } from '~/lib/stageLink'
import type { MotionOptions } from './motionLayers'

export const directorOptions = [
  { value: 'playback', label: '播放方式' },
  { value: 'layers', label: '畫面圖層' },
  { value: 'motion', label: '球員動作' },
] as const
export type DirectorOption = (typeof directorOptions)[number]['value'] | null

export const directorViews = [
  { value: 'video', label: '原片' },
  { value: 'follow', label: '跟拍' },
  { value: 'figure', label: '虛擬球員' },
] as const

export function directorView(view: MotionOptions['view']) {
  return (
    directorViews.find(item => item.value === (view === 'split' ? 'figure' : view)) ??
    directorViews[0]
  )
}

/** The preview knows the settings and analysis status. Only the playing
 * device can verify this hit's 3D alignment and rendering support. */
export function directorHighlight(
  scene: StageScene,
  layers: boolean,
  autoHighlight: boolean,
  analysis: string | undefined,
  saving: boolean,
  orbit = true,
) {
  if (scene.kind !== 'rally' && scene.kind !== 'reel') return null
  if (!layers || !autoHighlight) return { label: '關閉', note: '' }
  if (saving) return { label: '略過', note: '省流量模式 · 僅播第一遍' }
  if (scene.kind === 'rally') {
    if (analysis === 'failed') return { label: '無分析', note: '此球分析失敗' }
    if (analysis !== 'completed') return { label: '待分析', note: '此球分析中' }
  }
  return { label: orbit ? '放大＋3D' : '放大', note: '' }
}
