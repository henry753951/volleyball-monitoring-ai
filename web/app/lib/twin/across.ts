import { TRACK_GAP_S } from '~/utils/replay/rallyHighlight'
import { motionPerson, type MotionMedia, type MotionPerson } from '~/utils/replay/motionLayers'
import { alignedPose, ease, mix, samplePose, stablePose, type Contact } from './refine'

const complete = (p: MotionPerson | null): p is MotionPerson =>
  !!p?.ground && !!p.xyz && p.xyz.length >= 17
/** Tracks come at up to 60 pictures a second. */
const GAP = Math.ceil(TRACK_GAP_S * 60)

/** `alignedPose` lets go of the ball over this many frames. */
const RELEASE = 25
/**
 * At the contact a figure is moved to the ball, mostly in depth. In a highlight it keeps that place
 * from the first picture to the last; a player who slides across the floor gives the twin away.
 */
function settled(media: MotionMedia, pose: MotionPerson, at: number, hit: Contact | undefined) {
  if (!hit) return pose
  const { frames, width, height } = media
  const person = motionPerson(frames, hit.frame, hit.trackId)
  if (!complete(person)) return pose
  const still = stablePose(frames, hit.frame, person).ground!
  const moved = alignedPose(frames, hit.frame, person, hit, width, height).ground!
  const rest = 1 - ease(1 - Math.abs(hit.frame - at) / RELEASE)
  const by = [0, 1].map(i => (moved[i]! - still[i]!) * rest)
  const shift = (p: number[]) => p.map((v, i) => v + (by[i] ?? 0))
  return { ...pose, ground: shift(pose.ground!), xyz: pose.xyz!.map(shift) }
}

function sampled(
  media: MotionMedia,
  at: number,
  id: number | null,
  hit: Contact | undefined,
): MotionPerson | null {
  const { frames, width, height } = media
  function seen(from: number, step: 1 | -1) {
    for (let n = 0; n <= GAP; n++) {
      const index = from + n * step
      const person = motionPerson(frames, index, id)
      if (complete(person)) return { index, person }
    }
    return null
  }
  const a = seen(Math.floor(at), -1)
  const b = seen(Math.ceil(at), 1)
  if (!a || !b) {
    const only = a ?? b
    return only && alignedPose(frames, only.index, only.person, hit, width, height)
  }
  if (b.index - a.index <= 1) return samplePose(frames, a.index, a.person, at, hit, width, height)
  const from = alignedPose(frames, a.index, a.person, hit, width, height)
  const to = alignedPose(frames, b.index, b.person, hit, width, height)
  const t = (at - a.index) / (b.index - a.index)
  const between = (p: number[], q: number[]) => p.map((v, i) => mix(v, q[i]!, t))
  return {
    ...from,
    ground: between(from.ground!, to.ground!),
    xyz: from.xyz!.map((joint, i) => between(joint, to.xyz![i]!)),
  }
}

/**
 * The figure of a highlight at any moment. A short hole in its track is crossed in a straight
 * line, so the twin never falls back to the film for a few pictures.
 */
export function poseAcross(
  media: MotionMedia,
  at: number,
  id: number | null,
  hit: Contact | undefined,
) {
  const pose = sampled(media, at, id, hit)
  return pose && settled(media, pose, at, hit)
}

/**
 * The same, also when the player was lost for good: the figure stays where it was seen last. Back
 * at the place of the hit it would leap over the court and pull the camera with it.
 */
export function poseKept(media: MotionMedia, at: number, id: number | null, hit: Contact) {
  const now = poseAcross(media, at, id, hit)
  if (now) return now
  const step = at > hit.frame ? -1 : 1
  for (let frame = Math.round(at); (frame - hit.frame) * step <= 0; frame += step) {
    const person = motionPerson(media.frames, frame, id)
    if (!complete(person)) continue
    const pose = alignedPose(media.frames, frame, person, hit, media.width, media.height)
    return settled(media, pose, at, hit)
  }
  return null
}
