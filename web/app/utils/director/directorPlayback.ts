import type { StageScene } from '~/lib/stage/stageLink'
import { replayChoices, type Replay } from './scenarios'

/** The preview knows the settings and analysis status. Only the playing
 * device can verify this hit's 3D alignment and rendering support. */
export function directorHighlight(
  scene: StageScene,
  replay: Replay,
  analysis: string | undefined,
  saving: boolean,
) {
  if (scene.kind !== 'rally' && scene.kind !== 'reel') return null
  const { label } = replayChoices.find(item => item.value === replay)!
  if (replay === 'off') return { label, note: '' }
  if (saving) return { label: '略過', note: '省流量模式' }
  if (scene.kind === 'rally') {
    if (analysis === 'failed') return { label: '無分析', note: '分析失敗' }
    if (analysis !== 'completed') return { label: '待分析', note: '分析中' }
  }
  return { label, note: '' }
}
