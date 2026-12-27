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
) {
  if (scene.kind !== 'rally' && scene.kind !== 'reel') return null
  if (!layers) return { label: '關閉', note: 'AI 圖層已關閉，目前只播原片。' }
  if (!autoHighlight) return { label: '關閉', note: '只播第一次，不加播擊球特寫。' }
  if (saving) return { label: '略過', note: '目前省流量，暫停自動精華。' }
  if (scene.kind === 'reel')
    return { label: '自動精華', note: '集錦逐球判斷，每段先播完整片段，再視資料加播擊球特寫。' }
  if (analysis === 'failed') return { label: '無分析', note: '這球分析失敗，無法自動加播特寫。' }
  if (analysis !== 'completed')
    return { label: '待分析', note: '這球還沒有分析結果，播出時再判斷。' }
  return { label: '自動精華', note: '這球已分析，播出時再確認有沒有適合的擊球。' }
}
