/** The hall around the court: an octagon of stands, boards and lamps. The seats are
 * empty and dark, for everybody has to look at the court.
 *
 * It is made here from numbers and needs no file. Its light is painted on, so a frame costs a
 * few draw calls. The stand between the camera and the court is left out. */
import * as T from 'three'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'
import type { HallMoment } from './show'
import type { Kits } from './signs'

/** Half length and half width up to the boards, and how much of each corner is cut off. */
export const LONG = 15.5
export const WIDE = 11
const CUT = 5
/** Neighbouring stands meet at half of 45 degrees. */
const MITRE = Math.tan(Math.PI / 8)
const BOARD = 0.95
const TIERS = [
  { rows: 9, out: 0.9, low: 0.75, rise: 0.4 },
  { rows: 9, out: 10.4, low: 6, rise: 0.52 },
] as const
const TREAD = 0.85
const SPACING = 0.53
const LAMPS = 12.4

type Point = [along: number, out: number, up: number]

function randomness(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function texture(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  paint(ctx)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}

/** The back of one seat, to be repeated along a row. */
function chair() {
  return texture(64, 64, ctx => {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.roundRect(5, 4, 54, 60, [13, 13, 0, 0])
    ctx.fill()
    ctx.fillStyle = '#b9bec4'
    ctx.fillRect(5, 50, 54, 14)
  })
}

const PANEL = 512
/** The boards are screens: dark, with bright letters, and every other one belongs to a team. */
function boards() {
  const canvas = document.createElement('canvas')
  canvas.width = 4 * PANEL
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  map.wrapS = T.RepeatWrapping
  let shown: Kits | undefined
  let said: string | null = null
  /** For a moment all of them say the same, in the colour of the team that it is about. */
  function say(words: HallMoment['words']) {
    const next = words ? words.side + words.text : null
    if (next !== said) {
      said = next
      if (words) {
        const ground = shown?.[words.side] ?? '#1f5fae'
        const name = words.point ? shown?.signs?.[words.side].name : null
        const text = name ? `${name} ${words.text}` : words.text
        paintPanels(
          [0, 1, 2, 3].map(i => (i % 2 ? ['#0a1626', '#ffffff', text] : [ground, '#ffffff', text])),
        )
      } else write(shown)
    }
    map.offset.x = words ? words.since * 0.11 : 0
  }
  function write(kits: Kits | undefined) {
    shown = kits
    const { signs } = kits ?? {}
    paintPanels([
      ['#0a1626', '#cfe4ff', 'VOLLEYBALL'],
      [kits?.left ?? '#1f5fae', '#ffffff', signs?.left.name ?? 'SERVE · SET · SPIKE'],
      ['#0a1626', '#cfe4ff', 'VOLLEYBALL'],
      [kits?.right ?? '#1f5fae', '#ffffff', signs?.right.name ?? 'SERVE · SET · SPIKE'],
    ])
  }
  function paintPanels(panels: readonly (readonly string[])[]) {
    if (!ctx) return
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    panels.forEach(([ground = '', ink = '', words = ''], i) => {
      ctx.fillStyle = ground
      ctx.fillRect(i * PANEL, 0, PANEL, 128)
      // Slanted bands, as on a real screen between two spots.
      ctx.fillStyle = '#ffffff12'
      for (let x = 0; x < 5; x++) {
        ctx.beginPath()
        const at = i * PANEL + x * 110
        ctx.moveTo(at + 40, 0)
        ctx.lineTo(at + 80, 0)
        ctx.lineTo(at + 40, 128)
        ctx.lineTo(at, 128)
        ctx.fill()
      }
      ctx.fillStyle = ink
      ctx.font = `italic 900 70px 'Archivo Variable', Archivo, 'PingFang TC', 'Noto Sans TC', sans-serif`
      ctx.fillText(words.toUpperCase(), (i + 0.5) * PANEL, 68, 440)
    })
    map.needsUpdate = true
  }
  write(undefined)
  return { map, write, say }
}

/** Where a stand is: its direction from the middle, how far, and how far along to its side. */
interface Place {
  angle: number
  front: number
  shift: number
  width: number
}

/** Quads in the frame of one stand, with a colour that is its light as well. */
function builder({ angle, front, shift }: Place) {
  const normal = new T.Vector3(Math.cos(angle), 0, Math.sin(angle))
  const side = new T.Vector3(-normal.z, 0, normal.x)
  const position: number[] = []
  const color: number[] = []
  const uv: number[] = []
  const tint = new T.Color()
  function quad(
    points: [Point, Point, Point, Point],
    paint: string,
    light: number,
    map?: number[],
  ) {
    tint.set(paint).multiplyScalar(light)
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [along, out, up] = points[i]!
      const at = normal
        .clone()
        .multiplyScalar(front + out)
        .addScaledVector(side, along + shift)
      position.push(at.x + HALF_LENGTH, up, at.z + HALF_WIDTH)
      color.push(tint.r, tint.g, tint.b)
      uv.push(...(map?.slice(i * 2, i * 2 + 2) ?? [0, 0]))
    }
  }
  function mesh(name: string, options: T.MeshBasicMaterialParameters = {}) {
    const geometry = new T.BufferGeometry()
    for (const [key, list, size] of [
      ['position', position, 3],
      ['color', color, 3],
      ['uv', uv, 2],
    ] as const)
      geometry.setAttribute(key, new T.Float32BufferAttribute(list, size))
    const item = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, ...options }),
    )
    item.name = name
    return item
  }
  return { quad, mesh }
}

function stand(place: Place, maps: { chair: T.Texture | null; boards: T.Texture | null }) {
  const { angle, front, width } = place
  const group = new T.Group()
  const random = randomness(Math.round(angle * 1000) + 5)
  const half = (out: number) => width / 2 + out * MITRE
  /** The lamps are over the court, so it gets darker with every row. */
  const light = (out: number) => 0.1 + 0.42 * Math.exp(-out / 7)
  const seats = builder(place)
  const wall = (out: number, low: number, high: number, paint: string, strength = light(out)) =>
    seats.quad(
      [
        [-half(out), out, low],
        [half(out), out, low],
        [half(out), out, high],
        [-half(out), out, high],
      ],
      paint,
      strength,
    )
  const deck = (from: number, to: number, up: number, paint: string) =>
    seats.quad(
      [
        [-half(from), from, up],
        [half(from), from, up],
        [half(to), to, up],
        [-half(to), to, up],
      ],
      paint,
      light(from) * 0.8,
    )
  const chairs = builder(place)
  for (const { rows, out, low, rise } of TIERS) {
    wall(out, low - 0.75, low + 0.12, '#1d2f4c')
    for (let row = 0; row < rows; row++) {
      const near = out + row * TREAD
      const up = low + row * rise
      deck(near, near + TREAD, up, '#7d8288')
      wall(near + TREAD, up, up + rise, '#5d656d')
      // Blocks of seats between the aisles.
      const deep = near + TREAD * 0.62
      const space = half(near) - 0.3
      const aisle = width > 9 ? width * 0.26 : Infinity
      const blocks =
        aisle < space
          ? [
              [-space, -aisle - 0.6],
              [-aisle + 0.6, aisle - 0.6],
              [aisle + 0.6, space],
            ]
          : [[-space, space]]
      for (const [from, to] of blocks as [number, number][]) {
        const count = Math.max(1, Math.floor((to - from) / SPACING))
        chairs.quad(
          [
            [from, deep, up + 0.12],
            [to, deep, up + 0.12],
            [to, deep + 0.1, up + 0.8],
            [from, deep + 0.1, up + 0.8],
          ],
          '#2c4d80',
          light(near),
          [0, 0, count, 0, count, 1, 0, 1],
        )
      }
    }
  }
  // The passage under the upper tier, its front, and the wall behind everybody.
  wall(9.4, 3.9, 5.3, '#0c141d', 1)
  wall(10.35, 5.1, 6.15, '#1b335a', 0.75)
  wall(18.6, 10.4, 17, '#131d28', 0.8)
  const bright = builder(place)
  const long = half(0)
  // Whole panels, so that no word is cut in a corner. One is about 1.9 m long, four are a round.
  const start = Math.floor(random() * 4) / 4
  const end = start + Math.round(width / 1.9) / 4
  bright.quad(
    [
      [-long, 0, 0.04],
      [long, 0, 0.04],
      [long, 0, BOARD],
      [-long, 0, BOARD],
    ],
    '#ffffff',
    0.72,
    [start, 0, end, 0, end, 1, start, 1],
  )
  wall(0.02, 0, BOARD + 0.03, '#0b1219', 1)
  wall(0.55, 0, 1.25, '#1b2f52', 0.95)
  for (const up of [1.45, 1.62]) wall(0.56, up, up + 0.035, '#a9b0b6', 0.8)
  deck(0.02, TIERS[0].out, BOARD + 0.03, '#141d27')
  if (maps.boards) group.add(bright.mesh('boards', { map: maps.boards }))
  group.add(seats.mesh('seats'))
  if (maps.chair) group.add(chairs.mesh('chairs', { map: maps.chair, alphaTest: 0.5 }))
  const normal = new T.Vector2(Math.cos(angle), Math.sin(angle))
  /** Out of the picture as soon as the camera is where it stands. */
  function update(eye: T.Vector3) {
    const out = (eye.x - HALF_LENGTH) * normal.x + (eye.z - HALF_WIDTH) * normal.y
    group.visible = out < front - 0.4
  }
  return { group, update }
}

/** Two rows of lamps on their trusses. */
function rig() {
  const group = new T.Group()
  const bar = new T.MeshBasicMaterial({ color: '#25303b' })
  const lamp = new T.MeshBasicMaterial({ color: '#fff8e8', toneMapped: false })
  for (const side of [-1, 1]) {
    const z = HALF_WIDTH + side * 7.4
    for (const [y, dz] of [
      [0, 0],
      [0.5, 0],
      [0.25, 0.4],
    ] as const) {
      const beam = new T.Mesh(new T.BoxGeometry(30, 0.07, 0.07), bar)
      beam.position.set(HALF_LENGTH, LAMPS + y, z + dz)
      group.add(beam)
    }
    const lamps = new T.InstancedMesh(new T.BoxGeometry(0.95, 0.1, 0.42), lamp, 11)
    const at = new T.Object3D()
    for (let i = 0; i < 11; i++) {
      at.position.set(HALF_LENGTH + (i - 5) * 2.5, LAMPS - 0.2, z)
      at.rotation.x = side * 0.5
      at.updateMatrix()
      lamps.setMatrixAt(i, at.matrix)
    }
    group.add(lamps)
  }
  return group
}

export function createArena() {
  const group = new T.Group()
  const screens = boards()
  const maps = { chair: chair(), boards: screens?.map ?? null }
  if (maps.chair) maps.chair.wrapS = T.RepeatWrapping
  const stands = Array.from({ length: 8 }, (_, i) => {
    const angle = (i * Math.PI) / 4
    const [x, z] = [Math.cos(angle), Math.sin(angle)]
    if (i % 2 === 0) {
      const [front, width] = i % 4 ? [WIDE, LONG - CUT] : [LONG, WIDE - CUT]
      return stand({ angle, front, shift: 0, width: 2 * width }, maps)
    }
    // The middle of a corner is not on the line through the middle of the court.
    const corner = [Math.sign(x) * (LONG - CUT / 2), Math.sign(z) * (WIDE - CUT / 2)] as const
    const front = corner[0] * x + corner[1] * z
    const shift = corner[1] * x - corner[0] * z
    return stand({ angle, front, shift, width: CUT * Math.SQRT2 }, maps)
  })
  const lamps = rig()
  group.add(lamps, ...stands.map(item => item.group))
  function update(eye: T.Vector3) {
    for (const item of stands) item.update(eye)
    lamps.visible = eye.y < LAMPS - 1.5
  }
  return {
    group,
    lamps,
    update,
    write: (kits: Kits | undefined) => screens?.write(kits),
    say: (words: HallMoment['words']) => screens?.say(words),
  }
}
