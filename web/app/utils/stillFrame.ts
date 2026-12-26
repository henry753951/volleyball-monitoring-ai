const WIDTH = 640
const HEIGHT = 360
const WAIT_MS = 12_000
const frames = new Map<string, Promise<string | null>>()

/** One picture of a clip as a small image. Asked for again, the same one comes back at once. */
export function stillFrame(url: string, seconds: number): Promise<string | null> {
  const known = frames.get(url)
  if (known) return known
  const frame = new Promise<string | null>(resolve => {
    const video = Object.assign(document.createElement('video'), {
      muted: true,
      playsInline: true,
      preload: 'auto',
      src: url,
    })
    const finish = (value: string | null) => {
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      if (!value) frames.delete(url)
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), WAIT_MS)
    video.addEventListener('loadeddata', () => {
      video.currentTime = Math.min(seconds, (video.duration || seconds) / 2)
    })
    video.addEventListener('seeked', () => {
      const canvas = Object.assign(document.createElement('canvas'), {
        width: WIDTH,
        height: HEIGHT,
      })
      canvas.getContext('2d')?.drawImage(video, 0, 0, WIDTH, HEIGHT)
      finish(canvas.toDataURL('image/jpeg', 0.7))
    })
    video.addEventListener('error', () => finish(null))
  })
  frames.set(url, frame)
  return frame
}
