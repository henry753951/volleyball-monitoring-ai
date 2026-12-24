import { onBeforeUnmount, onMounted } from 'vue'
import type { StagePictureMessage } from '~/lib/stageLink'

const EVERY_MS = 200
const BUSY_EVERY_MS = 1_000
const WIDTH = 480
const HEIGHT = 270
const QUALITY = 0.6

export interface StageCopySource {
  video: () => HTMLVideoElement | null
  facts: () => Pick<StagePictureMessage, 'rallyId' | 'decided' | 'live'>
  busy: () => boolean
  /** A director's window is looking. */
  watched: () => boolean
}

/**
 * Sends the director a small copy of the picture on air, five times a second. The monitor then
 * shows what the audience really sees, and the desk does not play the same video again.
 */
export function useStageCopy(
  source: StageCopySource,
  send: (picture: Omit<StagePictureMessage, 'type'>) => void,
) {
  let canvas: HTMLCanvasElement | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  async function copy() {
    const video = source.watched() && !document.hidden ? source.video() : null
    if (video) {
      canvas ??= Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT })
      canvas.getContext('2d')?.drawImage(video, 0, 0, WIDTH, HEIGHT)
      const facts = source.facts()
      const image = await new Promise<Blob | null>(resolve =>
        canvas!.toBlob(resolve, 'image/jpeg', QUALITY),
      )
      if (image && !stopped) send({ jpeg: await image.arrayBuffer(), ...facts })
    }
    if (!stopped) timer = setTimeout(() => void copy(), source.busy() ? BUSY_EVERY_MS : EVERY_MS)
  }
  onMounted(() => void copy())
  onBeforeUnmount(() => {
    stopped = true
    clearTimeout(timer)
  })
}
