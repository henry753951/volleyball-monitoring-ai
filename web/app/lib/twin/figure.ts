// Adapted from henry753951/volley-sim2real, web/src/features/lab/court, revision eef23f6.
/** The player of the page, made here from numbers.
 *
 * The number, the shirt and the hands are what a viewer has to read; the face only has to be one.
 * Every limb is a closed shape that starts inside the one above it, so no pose can open a joint.
 * `loft` rounds the few rings that are given here. */
import * as T from 'three'
import type { Vec, XYZ } from './dress'
import { CENTRES, HINGES, onHand, SIDES, TIPS, WAIST, type Skeleton } from './bones'
import type { Dress } from './dress'
import { ring, round, sculpture, type Follow, type Ring } from './loft'

/** The two halves of the print show this many metres of a shirt of size 1. */
const PRINT = 0.36
const PRINT_Z = 0.275

const X: XYZ = [1, 0, 0]
const Y: XYZ = [0, 1, 0]
const Z: XYZ = [0, 0, 1]
const flat = [X, Y] as const
const upright = [Y, Z] as const
const octagon = round(8)
const hexagon = round(6)
/** Chest and back are flat, so that a number can be read on them. */
const TRUNK: Vec[] = [
  [0.6, -1],
  [0.93, -0.6],
  [1, 0.05],
  [0.9, 0.66],
  [0.55, 1],
  [-0.55, 1],
  [-0.9, 0.66],
  [-1, 0.05],
  [-0.93, -0.6],
  [-0.6, -1],
]
/** Faces of the trunk by the corner that they start from. */
const FRONT = [0, 8, 9]
const BACK = [3, 4, 5]
const PALM: Vec[] = [
  [1, 0.55],
  [0.72, 1],
  [-0.72, 1],
  [-1, 0.55],
  [-1, -0.55],
  [-0.72, -1],
  [0.72, -1],
  [1, -0.55],
]
const BLOCK: Vec[] = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
]

/** The hair over the line of the forehead: height over the joint, depth, half width, half
 * length, and how much the front is higher. */
type Cap = [number, number, number, number, number][]
const CAPS: Record<string, Cap> = {
  usual: [
    [0.112, -0.008, 0.081, 0.104, 0.03],
    [0.15, -0.004, 0.067, 0.086, 0.012],
    [0.176, -0.002, 0.034, 0.044, 0.004],
  ],
  crop: [
    [0.11, -0.008, 0.078, 0.1, 0.03],
    [0.144, -0.004, 0.063, 0.081, 0.012],
    [0.166, -0.002, 0.032, 0.041, 0.004],
  ],
  afro: [
    [0.125, -0.002, 0.108, 0.128, 0.03],
    [0.18, 0, 0.096, 0.112, 0.012],
    [0.222, 0.002, 0.05, 0.058, 0.004],
  ],
}
/** Hair at the back of the head: depth and height of a ring, half width and half length. */
const TAILS: Record<string, [number, number, number, number][] | undefined> = {
  ponytail: [
    [0.07, 0.1, 0.02, 0.018],
    [0.104, 0.092, 0.026, 0.026],
    [0.134, 0.05, 0.03, 0.032],
    [0.142, -0.01, 0.026, 0.03],
    [0.132, -0.075, 0.01, 0.012],
  ],
  bun: [
    [0.062, 0.082, 0.03, 0.028],
    [0.09, 0.076, 0.04, 0.036],
    [0.116, 0.07, 0.036, 0.032],
    [0.132, 0.067, 0.018, 0.016],
  ],
  braid: [
    [0.07, 0.07, 0.02, 0.018],
    [0.1, 0.05, 0.024, 0.022],
    [0.112, 0.01, 0.017, 0.016],
    [0.116, -0.03, 0.023, 0.02],
    [0.118, -0.07, 0.016, 0.015],
    [0.12, -0.11, 0.021, 0.018],
    [0.12, -0.16, 0.008, 0.008],
  ],
  bob_a: [
    [0.02, 0.1, 0.06, 0.04],
    [0.052, 0.06, 0.087, 0.056],
    [0.056, 0.0, 0.092, 0.058],
    [0.054, -0.05, 0.08, 0.048],
    [0.05, -0.066, 0.05, 0.03],
  ],
}

/** Round the limbs of this figure, in centimetres for a player of 1.8 m. */
const GIRTH = { upperarm: 29, lowerarm: 27.5, thigh: 47, calf: 34 }

export function sculpt({ rest, size }: Skeleton, dress: Dress) {
  const { loft, geometry, parts } = sculpture()
  const ink = (c: string) => new T.Color(c)
  const shirt = ink(dress.shirt)
  const trim = ink(dress.trim)
  const shorts = ink(dress.shorts)
  const pad = ink(dress.pads)
  const sock = ink(dress.sock)
  const shoe = ink(dress.shoe)
  const sole = ink(dress.sole)
  const skin = ink(dress.skin)
  const hair = ink(dress.hair)
  /** How much thicker a limb is than the usual one. */
  const thick = (limb: keyof typeof GIRTH) => {
    const round = dress.girth[limb]
    return round ? round / (GIRTH[limb]! * size) : 1
  }
  const has = (sides: Dress['padded'], sign: number) =>
    sides === 'both' || sides === (sign > 0 ? 'left' : 'right')
  /** A flat ring at a distance from a joint, in metres of a player of 1.8 m. */
  const from = (
    joint: T.Vector3,
    [x, y, z]: XYZ,
    [w, d]: Vec,
    follow: Ring['follow'],
    outline: readonly Vec[] = octagon,
    plane: readonly [XYZ, XYZ] = flat,
  ) =>
    ring(
      [joint.x + x * size, joint.y + y * size, joint.z + z * size],
      [w * size, d * size],
      follow,
      outline,
      plane,
    )
  /** Lifts the back of a ring, and lowers its front as much. */
  const lean = (made: Ring, lift: number) => {
    const middle = made.points.reduce((sum, p) => sum + p.y, 0) / made.points.length
    const deep = Math.max(...made.points.map(p => p.y - middle))
    for (const p of made.points) p.z += ((p.y - middle) / deep) * lift * size
    return made
  }
  const between = (a: T.Vector3, b: T.Vector3, t: number) => a.clone().lerp(b, t)

  const hips = rest[0]!,
    chest = rest[3]!,
    neck = rest[4]!,
    head = rest[6]!
  const middle = between(hips, chest, 0.5)
  /** The shirt gives way at its sides where a shoulder moves. */
  const yoke = (share: number) => (corner: number) => {
    const [u] = TRUNK[corner]!
    const { clavicle, halves } = SIDES[u > 0 ? 0 : 1]!
    const side = share * Math.max(0, (Math.abs(u) - 0.5) / 0.5)
    return [
      [3, 1 - side],
      [clavicle, side * 0.5],
      [halves.shoulder, side * 0.5],
    ] as Follow
  }
  const trunk = [
    from(hips, [0, -0.006, -0.06], [0.13, 0.088], [[0, 1]], TRUNK),
    from(hips, [0, -0.004, -0.068], [0.164, 0.122], [[0, 1]], TRUNK),
    from(hips, [0, -0.004, -0.052], [0.162, 0.12], [[0, 1]], TRUNK),
    from(hips, [0, -0.006, 0.015], [0.147, 0.105], [[0, 1]], TRUNK),
    from(middle, [0, -0.012, -0.012], [0.137, 0.096], [[WAIST, 1]], TRUNK),
    from(
      chest,
      [0, -0.02, 0.0],
      [0.15, 0.104],
      [
        [3, 0.75],
        [WAIST, 0.25],
      ],
      TRUNK,
    ),
    from(chest, [0, -0.018, 0.1], [0.172, 0.113], yoke(0.1), TRUNK),
    from(chest, [0, -0.012, 0.185], [0.182, 0.108], yoke(0.45), TRUNK),
    from(chest, [0, -0.002, 0.24], [0.156, 0.085], yoke(0.5), TRUNK),
    from(chest, [0, 0.004, 0.279], [0.077, 0.064], [[3, 1]], TRUNK),
    from(
      chest,
      [0, 0.003, 0.296],
      [0.062, 0.058],
      [
        [3, 0.7],
        [4, 0.3],
      ],
      TRUNK,
    ),
    from(
      chest,
      [0, 0.003, 0.285],
      [0.04, 0.04],
      [
        [3, 0.7],
        [4, 0.3],
      ],
      TRUNK,
    ),
  ]
  loft(
    'shirt',
    trunk,
    r => (r <= 1 || r >= 9 ? trim : shirt),
    ({ x, z }, band, face) => {
      const front = FRONT.includes(face)
      if (band < 3 || band > 7 || !(front || BACK.includes(face))) return [0, 0]
      const across = x / (PRINT * size)
      return [
        front ? 0.25 + across / 2 : 0.75 - across / 2,
        0.5 + ((z - hips.z) / size - PRINT_Z) / PRINT,
      ]
    },
    'cloth',
  )
  loft(
    'neck',
    [
      from(chest, [0, 0.004, 0.2], [0.05, 0.05], [[3, 1]]),
      from(neck, [0, 0, 0.02], [0.047, 0.049], [[4, 1]]),
      from(neck, [0, -0.016, 0.085], [0.043, 0.046], [[5, 1]]),
      from(head, [0, -0.006, 0.05], [0.04, 0.042], [[6, 1]]),
    ],
    skin,
  )
  skull()
  loft(
    'seat',
    [
      from(hips, [0, -0.008, 0.02], [0.132, 0.088], [[0, 1]], TRUNK),
      from(hips, [0, -0.008, -0.075], [0.15, 0.104], [[0, 1]], TRUNK),
      from(hips, [0, -0.012, -0.13], [0.128, 0.098], [[0, 1]], TRUNK),
      from(hips, [0, -0.014, -0.172], [0.055, 0.07], [[0, 1]], TRUNK),
    ],
    shorts,
    undefined,
    'cloth',
  )

  function skull() {
    const on: Follow = [[6, 1]]
    const oval = round(10)
    /** Where the hair starts, from the middle of the neck past ear and temple to the forehead:
     * height over the joint, and width there. A flat line would look like a cap. */
    const line: Vec[] = [
      [-0.022, 0.85],
      [-0.014, 0.9],
      [0.022, 0.99],
      [0.036, 1],
      [0.106, 0.97],
      [0.118, 0.98],
    ]
    const LINE = 3
    /** Height over the joint, depth, half width, half length, and how much the front is higher. */
    const shape: [number, number, number, number, number][] = [
      [-0.052, -0.05, 0.03, 0.034, 0],
      [-0.034, -0.038, 0.052, 0.06, 0.004],
      [-0.012, -0.027, 0.063, 0.077, 0.026],
      [0, -0.015, 0.078, 0.099, 0],
      ...(CAPS[dress.style] ?? CAPS.usual!),
    ]
    const rings = shape.map(([z, y, w, d, slope], r) => {
      const made = from(head, [0, y, z], [w, d], on, oval)
      made.points.forEach((p, c) => {
        const [u, v] = oval[c]!
        if (r !== LINE) {
          p.z -= v * slope * size
          return
        }
        // Corner 2 is the middle of the neck, and corner 7 that of the forehead.
        const [high, wide] = line[Math.abs(((c + 3) % 10) - 5)]!
        // The hair falls to one side of the forehead.
        const swept = v < -0.5 ? 0.02 * u * v * dress.part : 0
        p.set(p.x * wide, head.y + (p.y - head.y) * wide, p.z + (high + swept) * size)
      })
      return made
    })
    loft(
      'head',
      rings,
      r => (r < LINE ? skin : hair),
      undefined,
      r => (r < LINE ? 'skin' : 'hair'),
    )
    face()
    const tail = TAILS[dress.style]
    if (!tail) return
    loft(
      'tail',
      tail.map(([y, z, w, d], i) => {
        const [a, b] = [tail[Math.max(0, i - 1)]!, tail[Math.min(tail.length - 1, i + 1)]!]
        const way = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!)
        const up: XYZ = [0, -(b[1]! - a[1]!) / way, (b[0]! - a[0]!) / way]
        return from(head, [0, y, z], [w, d], on, hexagon, [X, up])
      }),
      hair,
      undefined,
      'hair',
    )
  }

  /** Nose, ears, eyes, brows and mouth. They are small, and tell where a player looks. */
  function face() {
    const on: Follow = [[6, 1]]
    const spot = (
      name: string,
      [x, y, z]: XYZ,
      [w, d, h]: XYZ,
      paint: T.Color,
      stuff: 'skin' | 'hair' | 'rubber' = 'skin',
    ) =>
      loft(
        name,
        [-1, -0.7, 0, 0.7, 1].map(t => {
          const wide = Math.max(0.08, Math.sqrt(1 - t * t))
          return from(head, [x, y, z + t * h], [w * wide, d * wide], on, hexagon)
        }),
        paint,
        undefined,
        stuff,
      )
    loft(
      'nose',
      [
        from(head, [0, -0.104, 0.052], [0.006, 0.008], on, hexagon),
        from(head, [0, -0.112, 0.034], [0.009, 0.012], on, hexagon),
        from(head, [0, -0.119, 0.018], [0.0135, 0.015], on, hexagon),
        from(head, [0, -0.108, 0.009], [0.01, 0.01], on, hexagon),
      ],
      skin,
    )
    const white = ink('#f1efe9')
    const iris = ink('#2a1c16')
    const lips = skin.clone().multiply(ink('#d98f86'))
    for (const sign of [-1, 1]) {
      spot('ear', [sign * 0.079, -0.006, 0.028], [0.008, 0.017, 0.027], skin)
      spot('eye', [sign * 0.031, -0.0985, 0.048], [0.0135, 0.0075, 0.0068], white, 'rubber')
      spot('iris', [sign * 0.031, -0.1045, 0.048], [0.0058, 0.0035, 0.0058], iris, 'rubber')
      spot('brow', [sign * 0.032, -0.1, 0.065], [0.0185, 0.007, 0.0036], hair, 'hair')
    }
    spot('mouth', [0, -0.101, -0.014], [0.021, 0.007, 0.005], lips)
  }

  for (const side of SIDES) {
    const { sign, halves } = side
    const name = (part: string) => (sign > 0 ? 'left ' : 'right ') + part
    const [shoulder, elbow, wrist] = [rest[side.arm]!, rest[side.fore]!, rest[side.hand]!] as const
    const [high, mid, low, lowMid] = side.rolls
    const cross = (joint: T.Vector3, x: number, w: number, d: number, f: Follow, y = 0, z = 0) =>
      from(joint, [sign * x, y, z], [w, d], f, octagon, upright)
    const upper = shoulder.distanceTo(elbow) / size
    const [upperarm, lowerarm] = [thick('upperarm'), thick('lowerarm')]
    const bare: Follow = [
      [halves.shoulder, 0.7],
      [high, 0.3],
    ]
    loft(
      name('sleeve'),
      [
        cross(
          shoulder,
          -0.095,
          0.036,
          0.03,
          [
            [3, 0.75],
            [side.clavicle, 0.25],
          ],
          -0.01,
          -0.03,
        ),
        cross(
          shoulder,
          -0.03,
          0.064,
          0.058,
          [
            [side.clavicle, 0.5],
            [halves.shoulder, 0.5],
          ],
          -0.004,
          -0.006,
        ),
        cross(
          shoulder,
          0.022,
          0.068,
          0.063,
          [
            [halves.shoulder, 0.7],
            [high, 0.3],
          ],
          0,
          -0.002,
        ),
        ...(dress.sleeves
          ? [
              cross(shoulder, 0.075, 0.063 * upperarm, 0.06 * upperarm, [
                [high, 0.85],
                [halves.shoulder, 0.15],
              ]),
              cross(shoulder, 0.132, 0.062 * upperarm, 0.058 * upperarm, [
                [high, 0.7],
                [mid, 0.3],
              ]),
              cross(shoulder, 0.152, 0.062 * upperarm, 0.058 * upperarm, [
                [high, 0.5],
                [mid, 0.5],
              ]),
              cross(shoulder, 0.146, 0.04 * upperarm, 0.04 * upperarm, [
                [high, 0.5],
                [mid, 0.5],
              ]),
            ]
          : [
              // A shirt without sleeves ends on the shoulder.
              cross(shoulder, 0.036, 0.064, 0.06, bare, 0, -0.002),
              cross(shoulder, 0.028, 0.044, 0.042, bare),
            ]),
      ],
      r => ((dress.sleeves ? r === 4 || r === 5 : r >= 2) ? trim : shirt),
      undefined,
      'cloth',
    )
    const bend: Follow = [[halves.elbow, 1]]
    loft(
      name('arm'),
      [
        ...(dress.sleeves
          ? []
          : [
              cross(shoulder, 0.0, 0.036, 0.036, bare),
              cross(shoulder, 0.045, 0.052 * upperarm, 0.052 * upperarm, bare),
            ]),
        cross(
          shoulder,
          0.09,
          (dress.sleeves ? 0.04 : 0.049) * upperarm,
          (dress.sleeves ? 0.04 : 0.048) * upperarm,
          [
            [high, 0.8],
            [mid, 0.2],
          ],
        ),
        cross(shoulder, 0.165, 0.045 * upperarm, 0.044 * upperarm, [[mid, 1]]),
        cross(shoulder, upper - 0.055, 0.041 * upperarm, 0.04 * upperarm, [[side.arm, 1]]),
        cross(elbow, 0, 0.041, 0.04, bend),
        cross(elbow, 0.05, 0.044 * lowerarm, 0.041 * lowerarm, [[low, 1]]),
        cross(elbow, 0.11, 0.042 * lowerarm, 0.038 * lowerarm, [
          [low, 0.45],
          [lowMid, 0.55],
        ]),
        cross(wrist, -0.07, 0.031, 0.027, [
          [lowMid, 0.4],
          [side.fore, 0.6],
        ]),
        cross(wrist, -0.012, 0.028, 0.022, [
          [side.fore, 0.5],
          [side.hand, 0.5],
        ]),
        cross(wrist, 0.03, 0.016, 0.01, [[side.hand, 1]], 0, -0.005),
      ],
      r => {
        // From above the elbow to the wrist.
        const at = dress.sleeves ? r : r - 2
        return at >= 1 && at <= 6 && has(dress.armSleeve, sign) ? pad : skin
      },
    )
    hand()
    leg()

    /** Blocks of the size of the recorded hand, set a little apart so that they can be told. */
    function hand() {
      const wide = (y: number) => 0.019 + (y - 0.019) * 1.18
      const place = (
        x: number,
        y: number,
        z: number,
        w: number,
        d: number,
        f: Follow,
        shape: readonly Vec[],
      ) => {
        const p = onHand(size, sign, x, y, z).add(wrist)
        return ring([p.x, p.y, p.z], [w * size, d * size], f, shape, upright)
      }
      const on: Follow = [[side.hand, 1]]
      loft(
        name('palm'),
        [
          place(0.744, 0.012, 0.4245, 0.007, 0.005, on, PALM),
          place(0.738, 0.012, 0.424, 0.033, 0.0185, on, PALM),
          place(0.79, 0.017, 0.423, 0.0415, 0.0185, on, PALM),
          place(0.822, 0.0195, 0.424, 0.044, 0.0155, on, PALM),
          place(0.829, 0.0195, 0.424, 0.04, 0.011, on, PALM),
        ],
        skin,
      )
      for (let d = 0; d < 5; d++) {
        const [cy, cz] = CENTRES[d]!
        const y = d ? wide(cy) : cy - 0.004
        const [a, b, c] = HINGES[d]!
        const bone = (n: number) => side.fingers + 3 * d + n
        const w = d === 0 ? 0.0115 : d === 4 ? 0.0082 : 0.0092
        const root = d
          ? place(a - 0.022, 0.0195 + (y - 0.0195) * 0.82, 0.424, w * 0.7, w * 0.7, on, BLOCK)
          : place(a - 0.036, cy + 0.036, 0.42, w * 0.9, w * 0.8, on, BLOCK)
        const share = (n: number): Follow => [
          [n ? bone(n - 1) : side.hand, 0.5],
          [bone(n), 0.5],
        ]
        loft(
          name('finger ' + d),
          [
            root,
            place(a, y, cz, w, w, share(0), BLOCK),
            place(b, y, cz, w, w, share(1), BLOCK),
            place(c, y, cz, w * 0.95, w * 0.92, share(2), BLOCK),
            place(TIPS[d]!, y, cz, w * 0.72, w * 0.66, [[bone(2), 1]], BLOCK),
          ],
          skin,
        )
      }
    }

    function leg() {
      const [hip, knee, ankle, toe] = [
        rest[side.thigh]!,
        rest[side.shin]!,
        rest[side.foot]!,
        rest[side.toe]!,
      ] as const
      const thigh: Follow = [[side.thigh, 1]]
      const shin: Follow = [[side.shin, 1]]
      const [stout, calf] = [thick('thigh'), thick('calf')]
      const hem = dress.long ? 0.1 : 0
      const at = (joint: T.Vector3, z: number, w: number, d: number, f: Follow, y = 0, x = 0) =>
        from(joint, [sign * x, y, z], [w, d], f)
      loft(
        name('short'),
        [
          at(hip, 0.075, 0.056, 0.07, [[0, 1]], 0.016, -0.03),
          at(
            hip,
            0.01,
            0.079,
            0.094,
            [
              [0, 0.5],
              [halves.hip, 0.5],
            ],
            0.016,
            -0.012,
          ),
          at(
            hip,
            -0.07,
            0.085,
            0.096,
            [
              [halves.hip, 0.45],
              [side.thigh, 0.55],
            ],
            0.014,
            -0.006,
          ),
          at(hip, -0.18 - hem, 0.085 * stout, 0.093 * stout, thigh, 0.01, -0.002),
          at(hip, -0.2 - hem, 0.0855 * stout, 0.093 * stout, thigh, 0.01, -0.002),
          at(hip, -0.19 - hem, 0.055, 0.06, thigh, 0.008, 0),
        ],
        r => (r === 3 ? trim : shorts),
        undefined,
        'cloth',
      )
      loft(
        name('leg'),
        [
          at(hip, -0.12, 0.06, 0.066, thigh, 0.008),
          at(hip, -0.215, 0.07 * stout, 0.076 * stout, thigh, 0.008),
          at(knee, 0.11, (0.055 * (1 + stout)) / 2, (0.06 * (1 + stout)) / 2, thigh, 0.002),
          at(knee, 0.04, 0.05, 0.054, [
            [side.thigh, 0.6],
            [halves.knee, 0.4],
          ]),
          at(knee, -0.045, 0.047, 0.05, [
            [side.shin, 0.6],
            [halves.knee, 0.4],
          ]),
          at(knee, -0.13, 0.05 * calf, 0.056 * calf, shin, 0.01),
          at(knee, -0.2, 0.047 * calf, 0.052 * calf, shin, 0.014),
          at(ankle, 0.14, 0.036, 0.04, shin, -0.002),
          at(ankle, 0.128, 0.039, 0.043, shin, -0.002),
          at(
            ankle,
            0.05,
            0.035,
            0.04,
            [
              [side.shin, 0.75],
              [side.foot, 0.25],
            ],
            -0.002,
          ),
          at(ankle, -0.02, 0.034, 0.042, [[side.foot, 1]], -0.004),
        ],
        r => (r >= (dress.highSocks ? 5 : 7) ? sock : skin),
        undefined,
        r => (r >= (dress.highSocks ? 5 : 7) ? 'cloth' : 'skin'),
      )
      /** A pad covers front and sides. Its back is inside the leg, where a bend cannot fold it. */
      const cup = (z: number, w: number, d: number, f: Follow, y: number, lift: number) => {
        const made = lean(at(knee, z, w, d, f, y), lift)
        for (const [c, p] of made.points.entries()) {
          const [, v] = octagon[c]!
          if (v > 0) p.y = knee.y + (v > 0.5 ? 0.006 : -0.002) * size
          if (v > 0.5) p.x = knee.x + (p.x - knee.x) * 0.4
        }
        return made
      }
      if (has(dress.padded, sign))
        loft(
          name('pad'),
          [
            at(knee, 0.03, 0.026, 0.028, thigh),
            cup(0.048, 0.057, 0.061, thigh, -0.001, -0.03),
            cup(
              0.02,
              0.06,
              0.066,
              [
                [side.thigh, 0.35],
                [halves.knee, 0.65],
              ],
              -0.006,
              -0.012,
            ),
            cup(
              -0.022,
              0.06,
              0.066,
              [
                [side.shin, 0.35],
                [halves.knee, 0.65],
              ],
              -0.006,
              0.012,
            ),
            cup(-0.056, 0.055, 0.06, shin, 0.002, 0.03),
            at(knee, -0.036, 0.024, 0.027, shin, 0.004),
          ],
          pad,
          undefined,
          'cloth',
        )
      const foot: Follow = [[side.foot, 1]]
      const front: Follow = [[side.toe, 1]]
      /** Half of a cross-section: the sole, its edge and the upper, as shares of width and height. */
      const boot: Vec[] = [
        [0.9, 0],
        [1, 0.16],
        [0.98, 0.32],
        [0.74, 0.78],
        [0.34, 1],
        [-0.34, 1],
        [-0.74, 0.78],
        [-0.98, 0.32],
        [-1, 0.16],
        [-0.9, 0],
      ]
      const floor = -0.0745
      const step = (y: number, w: number, tall: number, f: Follow, lift = 0, x = 0) =>
        from(ankle, [sign * x, y, floor + lift], [w, tall], f, boot, [X, Z])
      const reach = (ankle.y - toe.y) / size
      loft(
        name('shoe'),
        [
          step(0.066, 0.024, 0.062, foot, 0.008),
          step(0.05, 0.036, 0.094, foot, 0.002),
          step(0.012, 0.0395, 0.108, foot),
          step(-0.035, 0.041, 0.1, foot),
          step(-0.085, 0.045, 0.07, foot, 0, 0.002),
          step(
            -reach + 0.005,
            0.0485,
            0.058,
            [
              [side.foot, 0.5],
              [side.toe, 0.5],
            ],
            0,
            0.004,
          ),
          step(-reach - 0.05, 0.046, 0.048, front, 0, 0.003),
          step(-reach - 0.09, 0.034, 0.038, front, 0.004, -0.001),
          step(-reach - 0.105, 0.02, 0.022, front, 0.009, -0.002),
        ],
        (_, c) => (c === 0 || c === 1 || c >= 7 ? sole : shoe),
        undefined,
        'rubber',
      )
    }
  }
  return { geometry: geometry(), parts }
}

/** Block figures as strokes in a box of 1 by 1.8, from the top left. */
export const DIGITS = [
  'M.25,0L.75,0L1,.25L1,1.55L.75,1.8L.25,1.8L0,1.55L0,.25L.25,0L.75,0',
  'M.1,.42L.55,.1L.55,1.96',
  'M0,.5L0,.25L.25,0L.75,0L1,.25L1,.7L0,1.6L0,1.8L1.14,1.8',
  'M0,.45L0,.25L.25,0L.75,0L1,.25L1,.65L.78,.87L.4,.87M.78,.87L1,1.1L1,1.55L.75,1.8L.25,1.8L0,1.55L0,1.35',
  'M0,-.16L0,1.12L1.16,1.12M.82,.42L.82,1.96',
  'M1.08,0L.06,0L.03,.8L.75,.8L1,1.05L1,1.55L.75,1.8L.25,1.8L0,1.55L0,1.4',
  'M1,.45L1,.25L.75,0L.25,0L0,.25L0,1.55L.25,1.8L.75,1.8L1,1.55L1,1.1L.75,.85L.05,.85',
  'M-.12,0L1,0L1,.2L.42,1.96',
  'M.25,0L.75,0L1,.25L1,.65L.78,.87L.22,.87L0,.65L0,.25L.25,0L.75,0M.78,.87L1,1.1L1,1.55L.75,1.8L.25,1.8L0,1.55L0,1.1L.22,.87',
  'M0,1.35L0,1.55L.25,1.8L.75,1.8L1,1.55L1,.25L.75,0L.25,0L0,.25L0,.7L.25,.95L.95,.95',
]

/** The number of a player, on the left for the chest and on the right for the back. */
export function print(number: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.strokeStyle = 'white'
  ctx.lineWidth = 0.38
  const digits = [...String(number)].map(Number)
  for (const [x, tall] of [
    [128, 0.145],
    [384, 0.2],
  ] as const) {
    const high = (tall * 256) / PRINT
    // Two figures have to fit between the shoulders.
    const unit = high / 2.14
    const wide = unit * (digits.length > 1 && tall > 0.15 ? 0.82 : 1)
    digits.forEach((digit, i) => {
      ctx.save()
      ctx.translate(x + wide * (1.62 * (i - (digits.length - 1) / 2) - 0.5), 128 - 0.9 * unit)
      ctx.scale(wide, unit)
      ctx.stroke(new Path2D(DIGITS[digit]!))
      ctx.restore()
    })
  }
  const map = new T.CanvasTexture(canvas)
  map.anisotropy = 8
  return map
}
