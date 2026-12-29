import { HALF_LENGTH, HALF_WIDTH, projector, type Spot } from '~/lib/court/courtCamera'
import type { BroadcastView } from '~/lib/twin/renderer'
import type { MotionFrame } from '~/utils/replay/motionLayers'
import type { StageBox } from './stageOverlay'
import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stage/stageMotion'

/** Where the ball is taken when nobody measured it: a hand above the head. */
const REACH_M = 2.4
const [BODY_M, SHOULDERS_M] = [2, 0.8]

/** The same questions as on the film, asked of the virtual hall: where is the hit, who is near. */
export function hallPlaces(view: BroadcastView, frame: MotionFrame | undefined) {
  const project = projector(view.camera)
  const [wide, high] = [STAGE_WIDTH / view.width, STAGE_HEIGHT / view.height]
  const onStage = (spot: Spot) => {
    const at = project(spot)
    return at && { x: at.x * wide, y: at.y * high, scale: at.scale * high }
  }
  const place = ([x, y]: readonly number[], z: number) =>
    onStage({ x: x! - HALF_LENGTH, y: HALF_WIDTH - y!, z })
  const boxes: StageBox[] = (frame?.people ?? []).flatMap(person => {
    if (person.id === null || !person.ground) return []
    const lifted = person.height ?? 0
    const [foot, head] = [place(person.ground, lifted), place(person.ground, lifted + BODY_M)]
    if (!foot || !head) return []
    const width = SHOULDERS_M * foot.scale
    return [
      { trackId: person.id, x: foot.x - width / 2, y: head.y, width, height: foot.y - head.y },
    ]
  })
  return {
    boxes,
    /** The ball of a hit, or the hands of whoever hits; null when neither is known. */
    spotOf(hit: MotionFrame | undefined, trackId: number | null) {
      const ball = hit?.ball
      const ground = hit?.people.find(person => person.id === trackId && trackId !== null)?.ground
      const at = ball ? place(ball, ball[2] ?? 0) : ground ? place(ground, REACH_M) : null
      return at && { x: at.x, y: at.y }
    },
  }
}
