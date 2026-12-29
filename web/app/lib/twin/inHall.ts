/** Which pictures of a film can be shown as the virtual hall.
 *
 * After a point a broadcast cuts to faces and to the bench. For a moment two people there may be
 * taken for players on court, and the hall flashed up between the close-ups. */
import type { MotionMedia } from '~/utils/replay/motionLayers'

const ON_COURT = 3
/** The hall stays for less than this: it was a mistake, or not worth the change. */
const SHORTEST_S = 0.8
/** Everybody was lost for a moment, but the picture is the same. */
const LOST_S = 0.3

const known = new WeakMap<MotionMedia['frames'], { fps: number; list: boolean[] }>()
export function inHall({ frames }: MotionMedia, index: number, fps = 60) {
  let answer = known.get(frames)
  if (!answer || answer.list.length !== frames.length || answer.fps !== fps) {
    const counts = frames.map(
      ({ people }) =>
        people.filter(person => person.ground?.slice(0, 2).every(Number.isFinite)).length,
    )
    const least = Math.min(ON_COURT, Math.max(1, ...counts))
    const list = counts.map(count => count >= least)
    // What the film begins or ends with may be the rest of a longer stay.
    const settle = (value: boolean, shortest: number) => {
      for (let from = 0; from < list.length; from++) {
        if (list[from] !== value) continue
        let to = from
        while (to < list.length && list[to] === value) to++
        if (to - from < shortest * fps && from > 0 && to < list.length) list.fill(!value, from, to)
        from = to
      }
    }
    settle(false, LOST_S)
    settle(true, SHORTEST_S)
    answer = { fps, list }
    known.set(frames, answer)
  }
  return answer.list[index] ?? false
}
