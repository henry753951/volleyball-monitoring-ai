/** A scene may still fade out with its last picture. */
const EMPTY_AFTER_MS = 1_000

/** Without this the browser keeps the decoder and the data of a removed video for a long time. */
export function emptyVideo(video: HTMLVideoElement) {
  video.pause()
  setTimeout(() => {
    video.removeAttribute('src')
    video.load()
  }, EMPTY_AFTER_MS)
}
