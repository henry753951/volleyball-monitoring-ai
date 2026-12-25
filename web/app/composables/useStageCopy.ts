import { onBeforeUnmount, onMounted } from 'vue'
import type { StagePictureMessage } from '~/lib/stageLink'
import { copyGraphics } from '~/utils/stagePictureCopy'

/** About 25 pictures a second; a busy computer keeps its strength for the audience. */
const EVERY_MS = 40
const BUSY_EVERY_MS = 200
const WIDTH = 640
const HEIGHT = 360
const QUALITY = 0.62

export interface StageCopySource {
  video: () => HTMLVideoElement | null
  /** For a split screen: the element around all its pictures. */
  host: () => HTMLElement | null
  facts: () => Pick<StagePictureMessage, 'rallyId' | 'decided' | 'live'>
  busy: () => boolean
  /** A director's window is looking. */
  watched: () => boolean
}

/**
 * Sends the director a small copy of the picture on air with everything drawn on it. The monitor
 * then shows what the audience really sees, and the desk does not play the same video again.
 */
export function useStageCopy(
  source: StageCopySource,
  send: (picture: Omit<StagePictureMessage, 'type'>) => void,
) {
  let canvas: HTMLCanvasElement | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  async function copy() {
    const began = performance.now()
    const wanted = source.watched() && !document.hidden
    const host = wanted ? (source.host() ?? source.video()?.parentElement ?? null) : null
    if (host) {
      canvas ??= Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT })
      const context = canvas.getContext('2d')
      if (context) {
        context.fillStyle = '#0b0d10'
        context.fillRect(0, 0, WIDTH, HEIGHT)
        copyGraphics(context, host, WIDTH, HEIGHT)
      }
      const facts = source.facts()
      const image = await new Promise<Blob | null>(resolve =>
        canvas!.toBlob(resolve, 'image/jpeg', QUALITY),
      )
      if (image && !stopped) send({ jpeg: await image.arrayBuffer(), ...facts })
    }
    const wait = source.busy() || !host ? BUSY_EVERY_MS : EVERY_MS
    if (!stopped)
      timer = setTimeout(() => void copy(), Math.max(8, wait - (performance.now() - began)))
  }
  onMounted(() => void copy())
  onBeforeUnmount(() => {
    stopped = true
    clearTimeout(timer)
  })
}
