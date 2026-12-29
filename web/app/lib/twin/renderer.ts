import { flightColor, hitGroup } from '~/utils/replay/hitColors'
import { directedCamera } from './direction'
import { broadcastBall, broadcastCamera } from './director'
import { rallyCrop, steadied } from './cameraPlan'
import { blockPair } from './framing'
import { inHall } from './inHall'
import { lensAt, lensOf } from './lensPath'
import type { BallPlace } from '~/utils/stage/stageBallRoute'
import { matchBall } from './ball'
import { poseAcross, poseKept } from './across'
import { chunkAt } from './tracks'
import { createShadows } from './shadow'
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { createHalo } from './halo'
import { fromFilm, orbitFrame, guardOrbit, place, register, type Take, type Lens } from './lens'
import * as T from 'three'
import { createPlayers, dressFor } from './players'
import { createCourt } from './court'
import { hallLight } from './light'
import { quality } from './quality'
import { DUSK, type Kits } from './signs'
import { filmTone } from './tone'
import { squad, type Player } from './squad'
import type { CourtCamera } from '../court/courtCamera'
import {
  ease,
  mix,
  stablePose,
  samplePose,
  bridgeCourtPose,
  alignedPose,
  type Contact,
  type Edit,
} from './refine'
import { filmImpact } from './impact'
import { impactFlash } from '~/utils/replay/ballLight'
import type { HeroMark } from './aura'
import type { Segments } from '~/composables/replay/useMotionMedia'
import { shot, film, filmFrame } from './graphics'
import {
  motionPerson,
  monoTrail,
  type MotionMedia,
  type MotionPerson,
  type MotionFrame,
} from '~/utils/replay/motionLayers'
import type { HighlightFlight } from '~/utils/replay/rallyHighlight'
import type { MotionFigureInput } from '~/utils/replay/motionFigure'

export { onDressed } from './people/cast'

type Ctx = CanvasRenderingContext2D
type Participant = Contact & {
  label?: string
  person?: { jersey: string | null } | null
  side?: 'left' | 'right' | null
}
type ReplayTake = Take & {
  anchor: T.Vector3
  block?: { hit: Participant; anchor: T.Vector3; sourceId: number }
}
const world = (p: number[]) => new T.Vector3(p[0]!, p[2]!, p[1]!)
function surface(hall = true) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) return null
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true, alpha: true })
  const scene = new T.Scene()
  scene.background = new T.Color(DUSK)
  filmTone(renderer)
  renderer.shadowMap.enabled = true
  const court = createCourt(hall)
  const light = hallLight()
  const team = squad()
  const orb = matchBall()
  scene.add(orb.group)
  scene.add(court.group, team.group, light.group)
  const camera = new T.PerspectiveCamera(40, 16 / 9, 0.05, 400)
  const cameraAt = (
    target: T.Vector3,
    turn: number,
    pitch: number,
    range: number,
    w: number,
    h: number,
    focal: number,
    anchorY = 0.5,
  ) => {
    const theta = (turn * Math.PI) / 180,
      phi = (pitch * Math.PI) / 180
    camera.position
      .set(Math.sin(theta) * Math.cos(phi), Math.sin(phi), Math.cos(theta) * Math.cos(phi))
      .multiplyScalar(range)
      .add(target)
    camera.lookAt(target)
    camera.aspect = w / h
    camera.fov = (2 * Math.atan(h / (2 * focal)) * 180) / Math.PI
    camera.updateProjectionMatrix()
    camera.projectionMatrix.elements[9] = 2 * anchorY - 1
    camera.updateMatrixWorld()
    court.update(target.x, target.z, camera)
  }
  function draw(ctx: Ctx, w: number, h: number, ratio: number, overlay?: () => void) {
    if (renderer.getContext().isContextLost()) return false
    const now = quality()
    court.set(now)
    light.set(now)
    const width = Math.max(1, Math.round(w * ratio * now.sharp)),
      height = Math.max(1, Math.round(h * ratio * now.sharp))
    if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false)
    if (hall && now.mirror) court.reflect(renderer, scene, camera)
    renderer.render(scene, camera)
    overlay?.()
    ctx.drawImage(canvas, 0, 0, w, h)
    return true
  }
  function project(p: number[], w: number, h: number) {
    const v = world(p).project(camera)
    return { x: (w * (v.x + 1)) / 2, y: (h * (1 - v.y)) / 2, visible: v.z <= 1 && v.z >= -1 }
  }
  return { cameraAt, camera, draw, project, team, scene, renderer, court, orb }
}
type View = NonNullable<ReturnType<typeof surface>>
/** How far the camera travels along the net, in degrees. */
const TURN = 40
/** Without a kit of their own. */
const COLOURS = { left: '#edf2f8', right: '#088566' }
/** Everybody around a hit, before the camera leaves the film. */
/** True when everybody is dressed. */
function dressScene(people: readonly MotionPerson[], star: number | null, kits: Kits | undefined) {
  let ready = true
  for (const { id, ground } of people)
    if (id !== null && ground && id !== star) {
      const color = ground[0]! < 9 ? (kits?.left ?? COLOURS.left) : (kits?.right ?? COLOURS.right)
      ready = dressFor({ who: id, color }) && ready
    }
  return ready
}
function cinema(view: View) {
  const actor = createPlayers(true)
  const position = new T.Vector3()
  const { orb } = view
  const shade = createShadows(1)
  const halo = createHalo()
  const { cameraAt, camera, draw, project, scene } = view
  scene.add(actor.group, shade.mesh)
  const offsets = new WeakMap<MotionPerson, { lens: Lens; offset: T.Vector3 }>()
  return (
    ctx: Ctx,
    w: number,
    h: number,
    input: MotionFigureInput,
    media: MotionMedia,
    index: number,
    edit?: Edit | null,
    take?: ReplayTake,
    at = index,
  ) => {
    const { ground, joints, ball } = input
    const x = ground[0]!,
      z = ground[1]!
    position.set(x, 0, z)
    view.court.write(input.kits, at)
    const move = edit ? shot(edit) : null
    const orbit = move?.orbit ?? 1
    const registration = 1 - ease(orbit / 0.7)
    const star = motionPerson(media.frames, index, edit?.trackId ?? null)
    if (take && star && registration > 0) {
      const jointIds = [5, 6, 11, 12]
      const torso = jointIds
        .reduce((a, i) => a.add(world(joints[i]!)), new T.Vector3())
        .multiplyScalar(0.25)
      const observed = (i: number) => jointIds.reduce((a, j) => a + star.uv[j]![i]! * 0.25, 0)
      const pin = register(
        take.lens,
        torso,
        observed(0) / media.width - 0.5,
        (media.height * 0.5 - observed(1)) / media.width,
      )
      position.addScaledVector(pin, registration)
    }
    // A close-up of a hit keeps its figure to the end; else people come in as soon as they can.
    actor.start(edit?.hitFrame ?? {})
    const { color, jersey } = input
    const figure = actor.put({ position, color, jersey, who: edit?.trackId, joints, ground })
    actor.end()
    shade.reset()
    shade.add(position, joints, ground)
    orb.draw(ball, input.trail, at, registration, input.ballColor, take)
    const side = edit
      ? (motionPerson(media.frames, edit.hitFrame, edit.trackId)?.ground?.[0] ?? x)
      : x
    const block = take?.block
    // View across the two bodies instead of putting one behind the other.
    // Use the two held contacts, never the noisy instantaneous depth.
    const turn =
      block && take
        ? (block.anchor.x - take.anchor.x) * (block.anchor.z - take.anchor.z) < 0
          ? TURN
          : -TURN
        : move
          ? side < 9
            ? -TURN
            : TURN
          : input.angle
    const aim = world(joints[11]!)
      .lerp(world(joints[12]!), 0.5)
      .lerp(world(joints[5]!).lerp(world(joints[6]!), 0.5), 0.42)
    const anchor =
      block && take && move
        ? take.anchor.clone().lerp(block.anchor, 0.3 + 0.4 * move.transfer)
        : take?.anchor
    const frame = take && move && anchor ? orbitFrame(take, anchor, w, h, move.follow) : null
    const peak = Math.max(...joints.map(q => q[2]!))
    const focus = frame?.focus ?? aim.clone().setY(Math.max(1.02, peak * 0.54))
    // fromFilm already interpolates to the original lens. Varying this
    // endpoint again during the return introduces a second dolly and tilt.
    const pitch = move ? 4 : 12
    const range = block ? 7.8 : move ? 5.55 : 6.3
    const span = Math.max(block ? 4.2 : 0, frame?.span ?? Math.max(2.8, peak * 1.29) / input.zoom)
    cameraAt(focus, turn, pitch, range, w, h, (h * range) / span)
    if (take) fromFilm(camera, focus, take, w, h, orbit)
    const netPlayer = block && motionPerson(media.frames, index, block.hit.trackId)
    const netPose = block ? poseAcross(media, at, block.hit.trackId, block.hit) : null
    const guard: T.Vector3[] = []
    const people = media.frames[index]?.people ?? []
    const others: Player[] = []
    if (edit)
      for (const p of netPose && !netPlayer ? [...people, netPose] : people) {
        const opponent = block && (p === netPlayer || p === netPose) ? block.hit : undefined
        if (!p.ground || (p.id == null && !opponent) || p.id === edit.trackId || !p.xyz) continue
        // A late, almost coincident detection must not materialise a second
        // blocker over the established hands. Keep distinct double blocks.
        if (
          block &&
          netPlayer &&
          !opponent &&
          !media.frames[edit.hitFrame]?.people.some(other => other.sourceId === p.sourceId) &&
          duplicate(p, netPlayer, 0.7)
        )
          continue
        const person =
          (opponent && netPose) ||
          samplePose(media.frames, index, p, at, opponent, media.width, media.height)
        const q = world(person.ground!)
        if (take) {
          let entry = offsets.get(person)
          if (entry?.lens !== take.lens) {
            entry = { lens: take.lens, offset: place(take.lens, person, media.width, media.height) }
            offsets.set(person, entry)
          }
          q.addScaledVector(entry.offset, opponent ? registration : 1)
        }
        if (!opponent && q.distanceTo(camera.position) < range * 0.48) continue
        if (opponent && orbit > 0 && person.xyz) {
          const offset = q.clone().sub(world(person.ground!))
          for (const joint of person.xyz) guard.push(world(joint).add(offset))
        }
        const left = opponent?.side ? opponent.side === 'left' : q.x < 9
        others.push({
          x: q.x - 9,
          y: 4.5 - q.z,
          color: left ? (input.leftColor ?? COLOURS.left) : (input.rightColor ?? COLOURS.right),
          trackId: opponent?.trackId ?? p.id,
          jersey: opponent?.person?.jersey,
          marked: !!opponent,
          sampled: person,
        })
      }
    if (take) {
      if (orbit > 0) {
        const pin = position.clone().sub(world(ground))
        for (const joint of joints) guard.push(world(joint).add(pin))
        guardOrbit(camera, guard, ball ? orb.mesh.position : null, orbit)
      }
      view.court.update(focus.x, focus.z, camera)
    }
    const blocker = view.team.draw(others, media.frames, index, [])
    const { edge = 0, transfer = 0 } = move ?? {}
    if (
      !draw(ctx, w, h, Math.min(1, 1024 / w, 640 / h), () =>
        halo.draw(view.renderer, camera, [
          { meshes: figure, strength: edge * (blocker ? 1 - transfer : 1) },
          { meshes: blocker, strength: edge * transfer },
        ]),
      )
    )
      return false
    if (ball && edit?.impact != null) {
      const v = orb.mesh.position.clone().project(camera)
      if (Math.abs(v.z) <= 1)
        impactFlash(ctx, (w * (1 + v.x)) / 2, (h * (1 - v.y)) / 2, h, edit.impact)
    }
    if (input.projection) {
      const pos = project(ground, w, h)
      ctx.beginPath()
      ctx.ellipse(pos.x, pos.y, h * 0.073, h * 0.016, 0, 0, 2 * Math.PI)
      ctx.strokeStyle = '#72ffdc'
      ctx.lineWidth = h * 0.004
      ctx.stroke()
    }
    if (input.skeleton) {
      const pts = joints.map(p => project(p, w, h))
      ctx.lineCap = 'round'
      ctx.beginPath()
      for (const [a, b] of [
        [5, 6],
        [5, 7],
        [7, 9],
        [6, 8],
        [8, 10],
        [5, 11],
        [6, 12],
        [11, 12],
        [11, 13],
        [13, 15],
        [12, 14],
        [14, 16],
      ] as const) {
        ctx.moveTo(pts[a]!.x, pts[a]!.y)
        ctx.lineTo(pts[b]!.x, pts[b]!.y)
      }
      ctx.strokeStyle = '#09293788'
      ctx.lineWidth = h * 0.007
      ctx.stroke()
      ctx.strokeStyle = '#96ffe0'
      ctx.lineWidth = h * 0.003
      ctx.stroke()
      for (const p of pts.slice(5)) {
        ctx.beginPath()
        ctx.arc(p.x, p.y, h * 0.006, 0, 7)
        ctx.fillStyle = '#132b40'
        ctx.fill()
        ctx.stroke()
      }
    }
    return true
  }
}
// The programme and the tactical rail redraw at independent resolutions.
// Keep a bounded pair of surfaces instead of reallocating a GPU backbuffer
// twice per video frame. The close-up owns its own actor and mask passes.
const courts: Partial<Record<'rail' | 'programme', View | null>> = {}
let main: { render: ReturnType<typeof cinema>; renderer: T.WebGLRenderer } | null | undefined

function closeUp() {
  if (main === undefined) {
    const view = surface()
    main = view ? { render: cinema(view), renderer: view.renderer } : null
  }
  return main && !main.renderer.getContext().isContextLost() ? main.render : null
}
export function courtView(
  ctx: Ctx,
  w: number,
  h: number,
  cam: CourtCamera,
  players: Player[],
  frames: MotionFrame[],
  index: number,
  hits: readonly Contact[],
  ball: BallPlace | null,
  target: 'rail' | 'programme' = 'rail',
  at = index,
  outputWidth = w,
  kits?: Kits,
) {
  try {
    if (courts[target] === undefined) courts[target] = surface(target === 'programme')
    const wide = courts[target]
    if (!wide) return false
    wide.court.write(kits, at)
    wide.cameraAt(
      new T.Vector3(9 + (cam.look?.x ?? 0), cam.look?.z ?? 0, 4.5 - (cam.look?.y ?? 0)),
      cam.turn,
      cam.height,
      cam.distance,
      w,
      h,
      1700,
      cam.screenY / h,
    )
    wide.orb.draw(ball ? [ball.x + 9, 4.5 - ball.y, Math.max(0.105, ball.z)] : null, [], at, 0)
    if (ball) {
      // Preserve a legible ball on the narrow rail without covering the hand
      // with the much larger tactical marker used on a flat map.
      const mesh = wide.orb.mesh
      const depth = -mesh.position.clone().applyMatrix4(wide.camera.matrixWorldInverse).z
      mesh.scale.setScalar(Math.max(1, ((target === 'rail' ? 3.5 : 9) * depth) / (1700 * 0.105)))
      mesh.material.transparent = true
      mesh.material.opacity = ball.strength
    }
    wide.team.draw(
      players.map(player => {
        if (player.sampled) return player
        const hit =
          player.trackId == null
            ? undefined
            : hits.find(t => t.trackId === player.trackId && Math.abs(t.frame - index) < 25)
        const actor = player.observed ?? motionPerson(frames, index, player.trackId)
        if (!actor?.ground || !actor.xyz) return player
        const sampled = samplePose(frames, index, actor, at, hit)
        if (!sampled.ground) return player
        // The tactical rail supplies its own interpolated positions. Only
        // the full court follows the pose provider's ground coordinates.
        const ground = target === 'programme' ? sampled.ground : null
        const x = ground ? ground[0]! - 9 : player.x
        const y = ground ? 4.5 - ground[1]! : player.y
        const lock =
          hit && alignedPose(frames, index, actor, hit) !== stablePose(frames, index, actor)
        if (!lock || !hit) return { ...player, x, y, sampled }
        const weight = ease(1 - Math.abs(hit.frame - at) / 25)
        const base = ground ? samplePose(frames, index, actor, at).ground : null
        return {
          ...player,
          sampled,
          x: mix(base ? base[0]! - 9 : x, sampled.ground[0]! - 9, weight),
          y: mix(base ? 4.5 - base[1]! : y, 4.5 - sampled.ground[1]!, weight),
        }
      }),
      frames,
      index,
      hits,
    )
    if (wide.team.waiting) return false
    // The programme may be a 360px inset with a virtual 1920px projection.
    return wide.draw(
      ctx,
      w,
      h,
      Math.min(((target === 'rail' ? 1.25 : 1) * outputWidth) / w, 896 / w, 640 / h),
    )
  } catch {
    courts[target] = null
    return false
  }
}

function complete(point: number[] | null | undefined, dimensions = 3) {
  return !!point && point.length >= dimensions && point.slice(0, dimensions).every(Number.isFinite)
}

/** Use the exact same pose and hand-to-ball tolerance for the decision to
 * show the twin and for the render itself. Missing evidence stays on the film. */
function handAtBall(media: MotionMedia, hit: Contact) {
  const { frames, width, height } = media
  const actor = motionPerson(frames, hit.frame, hit.trackId)
  const ball = frames[hit.frame]?.ball
  if (
    !actor?.xyz ||
    actor.xyz.length < 17 ||
    !complete(actor.ground) ||
    !actor.xyz.every(p => complete(p)) ||
    !ball ||
    !complete(ball) ||
    ![5, 6, 9, 10, 11, 12].every(i => complete(actor.uv[i], 2))
  )
    return null
  const { xyz } = alignedPose(frames, hit.frame, actor, hit, width, height)
  return xyz && [9, 10].some(i => world(xyz[i]!).distanceTo(world(ball)) <= 0.62) ? xyz : null
}
function orbitLens(media: MotionMedia, hit: Contact, chunk: AnalysisFrameChunk | null | undefined) {
  const joints = handAtBall(media, hit)
  const lens = joints && lensOf(media, chunk, hit.frame)
  return lens ? { lens, anchor: bodyAnchor(joints) } : null
}

function bodyAnchor(joints: number[][]) {
  return world(joints[11]!)
    .lerp(world(joints[12]!), 0.5)
    .lerp(world(joints[5]!).lerp(world(joints[6]!), 0.5), 0.42)
}

/** Null when the twin can be shown, otherwise what is missing. */
export function orbitLack(
  media: MotionMedia,
  hit: Contact,
  chunk: AnalysisFrameChunk | null | undefined,
  reduced: boolean,
  /** A block that decides the point has to be seen as well. */
  winningBlock?: { flight: HighlightFlight; contact?: Contact } | null,
): string | null {
  if (reduced || typeof document === 'undefined') return 'still'
  try {
    if (winningBlock) {
      const { flight, contact } = winningBlock
      if (!contact || !blockPair(media, flight) || !handAtBall(media, contact)) return 'block'
    }
    if (!handAtBall(media, hit)) return 'hand'
    if (!orbitLens(media, hit, chunk)) return chunk ? 'court' : 'chunk'
    return closeUp() ? null : 'graphics'
  } catch {
    return 'error'
  }
}
export const canOrbit = (...given: Parameters<typeof orbitLack>) => orbitLack(...given) === null

interface Playback {
  seg?: Segments | null
  frameTime?: number
  chunk?: AnalysisFrameChunk | null
  nearby?: readonly AnalysisFrameChunk[]
  media: MotionMedia
  index: number
  edit?: Edit | null
  video: HTMLVideoElement | null
  hit?: Participant
  blocker?: Participant
  kits?: Kits
  color: string
  mode: { angle: number; zoom: boolean; skeleton: boolean; projection: boolean; smooth: boolean }
  ball: boolean
  reduced: boolean
  track: number | null
  imageBall?: { x: number; y: number }
  hero?: HeroMark
  destination?: { x: number; y: number }
  landing?: { x: number; y: number }
}
/**
 * Draws the hall once where nobody sees it. The first picture of it takes half a second to get
 * ready, and that would stand still in the middle of the move. False while clothes are missing.
 */
export function rehearse(w: number, h: number, options: Playback & { edit: Edit }) {
  const { edit, hit, kits, media } = options
  const color = (hit?.side && kits?.[hit.side]) || options.color
  const star = dressFor({ color, jersey: hit?.person?.jersey, who: edit.trackId }, true)
  const others = dressScene(media.frames[edit.hitFrame]?.people ?? [], edit.trackId, kits)
  if (!star || !others) return false
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (ctx) render(ctx, w, h, options)
  return true
}
export function render(ctx: Ctx, w: number, h: number, options: Playback) {
  const { media, index, video, mode, track, hit, kits } = options
  const pair = options.edit && blockPair(media, options.edit, options.nearby ?? options.chunk)
  const edit = options.edit?.block && !pair ? { ...options.edit, block: undefined } : options.edit
  const { frames, width, height } = media
  let take: ReplayTake | undefined
  const color = (hit?.side && kits?.[hit.side]) || options.color
  const move = edit ? shot(edit) : null
  const at = options.frameTime ?? edit?.frameTime ?? index
  const actor = motionPerson(frames, index, track)
  const pose = edit
    ? poseKept(media, at, track, { ...hit, frame: edit.hitFrame, trackId: edit.trackId })
    : actor && samplePose(frames, index, actor, at, hit, width, height, mode.smooth)
  const ball = options.ball ? broadcastBall(media, at, edit?.fps) : null
  if (edit && video && move) {
    const pieces = options.nearby ?? options.chunk
    const crop = rallyCrop(media, options.edit!, options.destination, pieces)
    const shown = steadied(crop, media, pieces, index, at)
    const framing = film(ctx, video, w, h, shown.x, shown.y, options.reduced ? 1 : crop.zoom)
    if (!options.reduced && move.blend < 1)
      filmImpact(
        ctx,
        framing,
        media,
        index,
        edit,
        options.seg,
        options.ball ? options.imageBall : undefined,
        options.hero,
      )
    const landing = options.landing
    if (
      landing &&
      edit.landed &&
      edit.flightEndFrame != null &&
      options.ball &&
      index >= edit.flightEndFrame
    ) {
      const t = (index - edit.flightEndFrame) / 16
      if (t <= 1) {
        ctx.save()
        ctx.globalAlpha = 1 - t
        ctx.lineWidth = h * 0.005
        ctx.strokeStyle = '#fff27b'
        ctx.beginPath()
        ctx.ellipse(
          framing.x + landing.x * framing.width,
          framing.top + landing.y * framing.height,
          h * (0.025 + 0.068 * ease(t)),
          h * (0.009 + 0.019 * ease(t)),
          0,
          0,
          Math.PI * 2,
        )
        ctx.stroke()
        ctx.restore()
      }
    }
    if (!move.blend) {
      dressFor({ color, jersey: hit?.person?.jersey, who: edit.trackId }, true)
      dressScene(frames[edit.hitFrame]?.people ?? [], edit.trackId, kits)
    }
    if (!move.blend || options.reduced || !pose?.xyz || !pose.ground) return true
    const camera = orbitLens(
      media,
      { ...hit, frame: edit.hitFrame, trackId: edit.trackId },
      chunkAt(options.nearby, edit.hitFrame) ?? options.chunk,
    )
    if (!camera) return true
    // The hall is seen by the camera of this very moment; that of the hit is somewhere else by now.
    const lens = lensAt(media, pieces, at) ?? camera.lens
    const frame = filmFrame(video, w, h, crop.x, crop.y, options.reduced ? 1 : crop.zoom)
    take = { ...camera, lens, crop: frame, imageBall: options.imageBall }
    if (pair) {
      const contact = options.blocker
      const other: Participant =
        contact?.frame === pair.frame && contact.trackId === pair.id
          ? contact
          : { frame: pair.frame, trackId: pair.id, group: 'block' }
      const guard = alignedPose(frames, pair.frame, pair.blocker, other, width, height)
      if (guard.xyz)
        take.block = {
          hit: { ...other, side: other.side ?? (pair.blocker.ground![0]! < 9 ? 'left' : 'right') },
          anchor: bodyAnchor(guard.xyz),
          sourceId: pair.blocker.sourceId,
        }
    }
  }
  if (!pose?.xyz || !pose.ground || pose.xyz.length < 17) return false
  const input: MotionFigureInput = {
    joints: pose.xyz,
    ground: pose.ground,
    ball: ball ?? null,
    trail: ball
      ? monoTrail(frames, index).slice(edit ? -Math.max(1, index - edit.hitFrame + 1) : 0)
      : [],
    ballColor: flightColor(hitGroup(hit?.group)),
    projection: !edit && mode.projection,
    skeleton: !edit && mode.skeleton,
    zoom: edit ? 1 : mode.zoom ? 1.26 : 1,
    angle: mode.angle,
    jersey: hit?.person?.jersey,
    color,
    leftColor: kits?.left,
    kits,
    rightColor: kits?.right,
  }
  ctx.save()
  try {
    ctx.globalAlpha = move?.blend ?? 1
    return !!closeUp()?.(ctx, w, h, input, media, index, edit, take, at) || !!edit
  } catch {
    main = null
    return !!edit
  } finally {
    ctx.restore()
  }
}

function duplicate(a: MotionPerson, b: MotionPerson, threshold = 0.8) {
  if (a.sourceId >= 0 && a.sourceId === b.sourceId) return true
  const area = (p: number[]) => Math.max(0, p[2]! - p[0]!) * Math.max(0, p[3]! - p[1]!)
  const x = a.box,
    y = b.box
  const intersection = area([
    Math.max(x[0]!, y[0]!),
    Math.max(x[1]!, y[1]!),
    Math.min(x[2]!, y[2]!),
    Math.min(x[3]!, y[3]!),
  ])
  return intersection > threshold * (area(x) + area(y) - intersection)
}

/** From where the picture was taken, for lines that are drawn over it. */
export interface BroadcastView {
  camera: CourtCamera
  width: number
  height: number
}

/** The same virtual court can fill the player or run in a draggable inset.
 * The projection uses a fixed 1080p reference even in the small window. */
export function broadcast(
  ctx: Ctx,
  w: number,
  h: number,
  media: MotionMedia,
  index: number,
  at: number,
  hits: readonly Contact[],
  kits: Kits | undefined,
  angle: number,
  auto: boolean,
  zoom: boolean,
  showBall: boolean,
  fps = 60,
): BroadcastView | null {
  const frames = media.frames
  const frame = frames[index]
  if (!frame || !inHall(media, index, fps)) return null
  const players: Player[] = []
  // Prefer linked roster tracks. An unlinked observation is still a real
  // pose, but must not inherit a jersey or touch from another player.
  const people = frame.people.filter(p => complete(p.ground))
  const selected = people.filter(p => p.id !== null)
  for (const p of people) {
    if (p.id !== null || !p.xyz || p.xyz.length < 17 || selected.some(q => duplicate(p, q)))
      continue
    selected.push(p)
  }
  for (const p of selected) {
    const pose = stablePose(frames, index, p)
    const x = pose.ground![0]!,
      z = pose.ground![1]!
    players.push({
      x: x - 9,
      y: 4.5 - z,
      color: x < 9 ? (kits?.left ?? '#1dbe89') : (kits?.right ?? '#f1f6fc'),
      trackId: p.id,
      observed: p,
    })
  }
  if (!people.length) {
    for (const person of frame.people) {
      const sampled = bridgeCourtPose(frames, index, person, at)
      if (!sampled?.ground) continue
      const x = sampled.ground[0]!
      players.push({
        x: x - 9,
        y: 4.5 - sampled.ground[1]!,
        trackId: person.id,
        color: x < 9 ? (kits?.left ?? '#1dbe89') : (kits?.right ?? '#f1f6fc'),
        sampled,
      })
    }
  }
  if (!players.length) return null
  const width = 1920,
    height = (width * h) / w
  const camera =
    (auto && directedCamera(media, at, hits, width, height, zoom, fps)) ||
    broadcastCamera(width, height, angle, zoom)
  const q = showBall && broadcastBall(media, at, fps)
  ctx.save()
  ctx.scale(w / width, h / height)
  const rendered = courtView(
    ctx,
    width,
    height,
    camera,
    players,
    frames,
    index,
    hits,
    q ? { x: q[0]! - 9, y: 4.5 - q[1]!, z: q[2]!, strength: 1, guessed: false } : null,
    'programme',
    at,
    w,
    kits,
  )
  ctx.restore()
  return rendered ? { camera, width, height } : null
}
