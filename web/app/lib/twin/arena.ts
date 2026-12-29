/** The hall around the court: an octagon of stands with people, boards and lamps.
 *
 * It is made here from numbers and needs no file. Its light is painted on, so a frame costs a
 * few draw calls. The stand between the camera and the court is left out. */
import * as T from 'three'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'

/** Half length and half width up to the boards, and how much of each corner is cut off. */
const LONG = 15.5
const WIDE = 11
const CUT = 5
/** Neighbouring stands meet at half of 45 degrees. */
const MITRE = Math.tan(Math.PI / 8)
const BOARD = 0.95
const TIERS = [
  { rows: 9, out: 0.9, low: 0.75, rise: 0.4, seat: '#1c4e80' },
  { rows: 9, out: 10.4, low: 6, rise: 0.52, seat: '#17406b' },
] as const
const TREAD = 0.85
const SPACING = 0.56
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

const COLUMNS = 8
const LINES = 4
const FACES = ['#f0c6a4', '#dba67d', '#b97c55', '#8a5638', '#f3d0b3']
const HAIR = ['#18130f', '#2c1d14', '#4b301d', '#7a5a37', '#1b1b20']
const SHIRTS = [
  '#8f4a4f',
  '#486a92',
  '#b9bebd',
  '#2a3643',
  '#9c8757',
  '#4d7771',
  '#6c7680',
  '#6b5064',
]

/** People on their seats, every one of them different. */
function people() {
  const random = randomness(77)
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)]!
  return texture(1024, 640, ctx => {
    for (let i = 0; i < COLUMNS * LINES; i++) {
      ctx.save()
      ctx.translate((i % COLUMNS) * 128 + 64, Math.floor(i / COLUMNS) * 160)
      const skin = pick(FACES)
      const shirt = SHIRTS[i % SHIRTS.length]!
      const lean = (random() - 0.5) * 9
      const cheers = i % 6 === 0
      const round = (x: number, y: number, w: number, h: number, r: number, color: string) => {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.roundRect(x, y, w, h, r)
        ctx.fill()
      }
      const line = (color: string, width: number, ...points: [number, number][]) => {
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.lineCap = ctx.lineJoin = 'round'
        ctx.beginPath()
        points.forEach(([x, y], n) => (n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
        ctx.stroke()
      }
      const trousers = pick(['#1d2530', '#33404f', '#56606b'])
      line(trousers, 21, [-13, 122], [-19, 154])
      line(trousers, 21, [13, 122], [19, 154])
      round(-25 + lean / 2, 58, 50, 68, 17, shirt)
      ctx.fillStyle = '#0000001f'
      ctx.fillRect(-24 + lean / 2, 104, 48, 20)
      for (const side of [-1, 1]) {
        const at = side * 24 + lean / 2
        if (cheers) {
          line(shirt, 15, [at, 72], [at + side * 13, 50])
          line(skin, 11, [at + side * 13, 48], [at + side * 9, 17])
        } else {
          line(shirt, 15, [at, 72], [at + side * 6, 96])
          line(skin, 11, [at + side * 6, 98], [side * 9, 116])
        }
      }
      round(-7 + lean, 46, 14, 18, 6, skin)
      const hair = pick(HAIR)
      ctx.fillStyle = hair
      ctx.beginPath()
      ctx.ellipse(lean, 32, 17, 20, 0, 0, 7)
      ctx.fill()
      if (random() < 0.4) round(lean - 17, 30, 34, 30, 9, hair)
      ctx.fillStyle = skin
      ctx.beginPath()
      ctx.ellipse(lean, 37, 13, 16, 0, 0, 7)
      ctx.fill()
      ctx.restore()
    }
  })
}

/** One long board: the sport, and nobody who would have to be asked. */
function boards() {
  return texture(2048, 128, ctx => {
    const panels = [
      ['#0c2f5c', '#ffffff', 'VOLLEYBALL'],
      ['#f2f5f7', '#0c2f5c', 'SERVE · SET · SPIKE'],
      ['#0d7d7a', '#ffffff', 'VOLLEYBALL'],
      ['#ffc83a', '#14283f', 'EVERY TOUCH COUNTS'],
    ] as const
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    panels.forEach(([ground, ink, words], i) => {
      ctx.fillStyle = ground
      ctx.fillRect(i * 512, 0, 512, 128)
      ctx.fillStyle = ink
      ctx.font = `italic 900 ${words.length > 12 ? 40 : 66}px Archivo, Arial, sans-serif`
      ctx.fillText(words, i * 512 + 256, 68, 470)
    })
  })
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

function stand(place: Place, maps: { crowd: T.Texture | null; boards: T.Texture | null }) {
  const { angle, front, width } = place
  const group = new T.Group()
  const random = randomness(Math.round(angle * 1000) + 5)
  const half = (out: number) => width / 2 + out * MITRE
  /** The lamps are over the court, so it gets darker with every row. */
  const light = (out: number) => 0.13 + 0.62 * Math.exp(-out / 8)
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
  const crowd = builder(place)
  const taken: (() => void)[] = []
  for (const { rows, out, low, rise, seat } of TIERS) {
    wall(out, low - 0.75, low + 0.12, '#33475c')
    for (let row = 0; row < rows; row++) {
      const near = out + row * TREAD
      const up = low + row * rise
      deck(near, near + TREAD, up, '#7d8790')
      wall(near + TREAD * 0.92, up, up + rise + 0.34, seat)
      // Two aisles, where nobody sits.
      const space = half(near) - 0.35
      const aisle = width * 0.26
      for (let along = -space; along < space; along += SPACING) {
        if (width > 9 && Math.abs(Math.abs(along) - aisle) < 0.55) continue
        if (random() < 0.09) continue
        const cell = Math.floor(random() * COLUMNS * LINES)
        const [u, v] = [(cell % COLUMNS) / COLUMNS, 1 - Math.floor(cell / COLUMNS) / LINES]
        const [w, h] = [0.36, 0.92 + random() * 0.12]
        const middle = along + (random() - 0.5) * 0.1
        const deep = near + TREAD * 0.6
        const strength = light(near) * (0.58 + random() * 0.2)
        taken.push(() =>
          crowd.quad(
            [
              [middle - w, deep, up],
              [middle + w, deep, up],
              [middle + w, deep, up + h],
              [middle - w, deep, up + h],
            ],
            '#ffffff',
            strength,
            [u, v - 1 / LINES, u + 1 / COLUMNS, v - 1 / LINES, u + 1 / COLUMNS, v, u, v],
          ),
        )
      }
    }
  }
  // In mixed order, so that a part of the list is a part of every row.
  for (let i = taken.length - 1; i > 0; i--) {
    const other = Math.floor(random() * (i + 1))
    ;[taken[i], taken[other]] = [taken[other]!, taken[i]!]
  }
  for (const sit of taken) sit()
  // The passage under the upper tier, its front, and the wall behind everybody.
  wall(9.4, 3.9, 5.3, '#0c141d', 1)
  wall(10.35, 5.1, 6.15, '#0f3a63', 0.62)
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
    0.8,
    [start, 0, end, 0, end, 1, start, 1],
  )
  wall(0.02, 0, BOARD + 0.03, '#0b1219', 1)
  deck(0.02, TIERS[0].out, BOARD + 0.03, '#141d27')
  if (maps.boards) group.add(bright.mesh('boards', { map: maps.boards }))
  group.add(seats.mesh('seats'))
  const audience = maps.crowd && crowd.mesh('crowd', { map: maps.crowd, alphaTest: 0.5 })
  if (audience) group.add(audience)
  const normal = new T.Vector2(Math.cos(angle), Math.sin(angle))
  /** Out of the picture as soon as the camera is where it stands. */
  function update(eye: T.Vector3) {
    const out = (eye.x - HALF_LENGTH) * normal.x + (eye.z - HALF_WIDTH) * normal.y
    group.visible = out < front - 0.4
  }
  function fill(share: number) {
    if (!audience) return
    audience.visible = share > 0
    audience.geometry.setDrawRange(0, Math.round(taken.length * share) * 6)
  }
  return { group, update, fill }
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
  const maps = { crowd: people(), boards: boards() }
  if (maps.boards) maps.boards.wrapS = T.RepeatWrapping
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
  function fill(share: number) {
    for (const item of stands) item.fill(share)
  }
  return { group, lamps, update, fill }
}
