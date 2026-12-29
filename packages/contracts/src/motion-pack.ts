/**
 * The motion of a rally, small enough for a phone. Two frames that follow each other are almost the
 * same, so only the difference is written: metres to the millimetre, picture points to a tenth of a
 * pixel. The reader keeps plain numbers and builds a frame when somebody looks at it.
 */
const MAGIC = 'VMP1'
/** As many frames as a camera move looks around itself, and some more. */
const KEPT = 90

interface Person {
  id: number | null
  sourceId: number
  box: number[]
  uv: number[][]
  xyz: number[][] | null
  foot: number[] | null
  ground: number[] | null
  height: number | null
  airborne: boolean
  steady?: boolean
  held?: boolean
  action: string
  body: string
  detail: string
  skill: string
  prob: number
}
interface Frame {
  people: Person[]
  phase: string | null
  group: string | null
  ball: number[] | null
}
export interface PackedMotionMedia {
  version: 1
  runId: string
  sha256: string
  width: number
  height: number
  frames: Frame[]
}

const NUMBERS = [
  { key: 'box', size: 4, step: 1, scale: 10 },
  { key: 'uv', size: 34, step: 2, scale: 10 },
  { key: 'xyz', size: 51, step: 3, scale: 1000 },
  { key: 'ground', size: 3, step: 1, scale: 1000 },
  { key: 'foot', size: 2, step: 1, scale: 10 },
  { key: 'height', size: 1, step: 1, scale: 1000 },
  { key: 'prob', size: 1, step: 1, scale: 1000 },
] as const
const WORDS = ['action', 'detail', 'body', 'skill'] as const
const VALUES = NUMBERS.reduce((sum, item) => sum + item.size, 0)
/** Picture points and the rest of a person: number, source, flags and the four words. */
const FACTS = 3 + WORDS.length
const HAS = { xyz: 1, ground: 2, foot: 4, height: 8 } as const
const FLAG = { airborne: 16, steadyKnown: 32, steady: 64, heldKnown: 128, held: 256 } as const

class Writer {
  private bytes = new Uint8Array(1 << 10)
  length = 0
  put(value: number) {
    let rest = value < 0 ? -value * 2 - 1 : value * 2
    if (this.length + 8 > this.bytes.length) {
      const wider = new Uint8Array(this.bytes.length * 2)
      wider.set(this.bytes)
      this.bytes = wider
    }
    while (rest > 127) {
      this.bytes[this.length++] = (rest % 128) | 128
      rest = Math.floor(rest / 128)
    }
    this.bytes[this.length++] = rest
  }
  done() {
    return this.bytes.subarray(0, this.length)
  }
}

/** Frame by frame, so nobody has to hold the whole rally. */
export function motionPacker(header: Omit<PackedMotionMedia, 'frames'>): {
  add: (frame: Frame) => void
  finish: () => Uint8Array
} {
  const words: string[] = []
  const known = new Map<string, number>()
  /** 0 is "nothing". */
  const word = (value: string | null | undefined) => {
    if (value === null || value === undefined) return 0
    let index = known.get(value)
    if (index === undefined) {
      words.push(value)
      index = words.length
      known.set(value, index)
    }
    return index
  }
  // Every kind of number has a stream of its own: like stands beside like.
  const streams = Array.from({ length: 2 + 3 + FACTS + VALUES }, () => new Writer())
  const [counts, scene, ...rest] = streams as [Writer, Writer, ...Writer[]]
  const ball = rest.slice(0, 3)
  const facts = rest.slice(3, 3 + FACTS)
  const values = rest.slice(3 + FACTS)
  const before = new Map<number, Int32Array>()
  let lastBall = [0, 0, 0]
  let lastFacts: number[][] = []
  let frames = 0
  return {
    add(frame) {
      frames += 1
      counts.put(frame.people.length)
      scene.put(word(frame.phase))
      scene.put(word(frame.group))
      scene.put(frame.ball ? 1 : 0)
      if (frame.ball) {
        const now = frame.ball.map(value => Math.round(value * 1000))
        now.forEach((value, axis) => ball[axis]!.put(value - lastBall[axis]!))
        lastBall = now
      }
      lastFacts = frame.people.map((person, place) => {
        const flags =
          (person.xyz ? HAS.xyz : 0) |
          (person.ground ? HAS.ground : 0) |
          (person.foot ? HAS.foot : 0) |
          (person.height !== null && person.height !== undefined ? HAS.height : 0) |
          (person.airborne ? FLAG.airborne : 0) |
          (person.steady === undefined ? 0 : FLAG.steadyKnown) |
          (person.steady ? FLAG.steady : 0) |
          (person.held === undefined ? 0 : FLAG.heldKnown) |
          (person.held ? FLAG.held : 0)
        const now = [
          person.id === null ? 0 : person.id + 1,
          person.sourceId,
          flags,
          ...WORDS.map(key => word(person[key])),
        ]
        const last = lastFacts[place]
        now.forEach((value, index) => facts[index]!.put(value - (last?.[index] ?? 0)))
        const old = before.get(person.sourceId) ?? new Int32Array(VALUES)
        const fresh = Int32Array.from(old)
        let at = 0
        for (const { key, size, scale } of NUMBERS) {
          const value = person[key]
          if (value !== null && value !== undefined) {
            const flat = typeof value === 'number' ? [value] : (value as number[][]).flat()
            if (flat.length !== size || !flat.every(Number.isFinite))
              throw new Error(`motion ${key} is not of the usual shape`)
            flat.forEach((number, index) => {
              fresh[at + index] = Math.round(number * scale)
              values[at + index]!.put(fresh[at + index]! - old[at + index]!)
            })
          }
          at += size
        }
        before.set(person.sourceId, fresh)
        return now
      })
    },
    finish() {
      const parts = streams.map(stream => stream.done())
      const head = new TextEncoder().encode(
        JSON.stringify({ ...header, frames, words, lengths: parts.map(part => part.length) }),
      )
      const all = new Uint8Array(
        8 + head.length + parts.reduce((sum, part) => sum + part.length, 0),
      )
      all.set(new TextEncoder().encode(MAGIC))
      new DataView(all.buffer).setUint32(4, head.length)
      all.set(head, 8)
      let at = 8 + head.length
      for (const part of parts) {
        all.set(part, at)
        at += part.length
      }
      return all
    },
  }
}

export function packMotion(media: PackedMotionMedia) {
  const { frames, ...header } = media
  const packer = motionPacker(header)
  for (const frame of frames) packer.add(frame)
  return packer.finish()
}

/**
 * A list whose members are built when they are looked at. Whoever looks again soon gets the same
 * one; those that nobody needs any more are forgotten.
 */
export function lazyList<T>(length: number, build: (index: number) => T, kept: number): T[] {
  const list: T[] = []
  const made = new Map<number, T>()
  for (let index = 0; index < length; index += 1)
    Object.defineProperty(list, index, {
      enumerable: true,
      configurable: true,
      get() {
        let item = made.get(index)
        if (item === undefined) {
          item = build(index)
          made.set(index, item)
          if (made.size > kept) made.delete(made.keys().next().value!)
        }
        return item
      },
    })
  return list
}
const lazy = new WeakSet<object>()
/** Every member changed when it is looked at; an ordinary list is changed at once. */
export function mapLazily<T>(list: T[], change: (item: T, index: number) => T): T[] {
  if (!lazy.has(list)) return list.map(change)
  const next = lazyList(list.length, index => change(list[index]!, index), KEPT)
  lazy.add(next)
  return next
}

export function unpackMotion(source: ArrayBuffer | Uint8Array): PackedMotionMedia {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source)
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) throw new Error('not packed motion')
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4)
  const {
    frames: count,
    words,
    lengths,
    ...header
  } = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + size))) as Omit<
    PackedMotionMedia,
    'frames'
  > & { frames: number; words: string[]; lengths: number[] }
  const broken = () => new Error('packed motion is cut off')
  let start = 8 + size
  // Every frame and every person takes at least one byte, so nothing larger is ever set aside.
  if (
    lengths.length !== 2 + 3 + FACTS + VALUES ||
    lengths.reduce((sum, length) => sum + length, start) !== bytes.length ||
    !(count >= 0 && count <= lengths[0]!)
  )
    throw broken()
  const readers = lengths.map(length => {
    let at = start
    start += length
    const end = start
    return () => {
      let value = 0
      let place = 1
      for (;;) {
        if (at >= end) throw broken()
        const byte = bytes[at++]!
        value += (byte & 127) * place
        if (byte < 128) break
        place *= 128
      }
      return value % 2 ? -(value + 1) / 2 : value / 2
    }
  })
  const [counts, scene, ...rest] = readers as [() => number, () => number, ...(() => number)[]]
  const ballOf = rest.slice(0, 3)
  const factsOf = rest.slice(3, 3 + FACTS)
  const valuesOf = rest.slice(3 + FACTS)
  const first = new Int32Array(count + 1)
  for (let index = 0; index < count; index += 1) first[index + 1] = first[index]! + counts()
  const total = first[count]!
  if (total > lengths[5]!) throw broken()
  const scenes = new Int16Array(count * 3)
  const balls = new Int32Array(count * 3)
  const facts = new Int32Array(total * FACTS)
  const values = new Int32Array(total * VALUES)
  const rowOf = new Map<number, number>()
  const lastBall = [0, 0, 0]
  for (let index = 0; index < count; index += 1) {
    for (let k = 0; k < 3; k += 1) scenes[index * 3 + k] = scene()
    if (scenes[index * 3 + 2])
      for (let axis = 0; axis < 3; axis += 1)
        balls[index * 3 + axis] = lastBall[axis]! += ballOf[axis]!()
    const people = first[index + 1]! - first[index]!
    const earlier = index ? first[index]! - first[index - 1]! : 0
    for (let place = 0; place < people; place += 1) {
      const row = first[index]! + place
      const last = place < earlier ? first[index - 1]! + place : -1
      for (let k = 0; k < FACTS; k += 1)
        facts[row * FACTS + k] = factsOf[k]!() + (last < 0 ? 0 : facts[last * FACTS + k]!)
      const flags = facts[row * FACTS + 2]!
      const old = rowOf.get(facts[row * FACTS + 1]!)
      let at = 0
      for (const { key, size: width } of NUMBERS) {
        const present = !(key in HAS) || flags & HAS[key as keyof typeof HAS]
        for (let k = at; k < at + width; k += 1)
          values[row * VALUES + k] =
            (old === undefined ? 0 : values[old * VALUES + k]!) + (present ? valuesOf[k]!() : 0)
        at += width
      }
      rowOf.set(facts[row * FACTS + 1]!, row)
    }
  }
  const text = (index: number) => (index ? words[index - 1]! : null)
  const personAt = (row: number): Person => {
    const fact = (k: number) => facts[row * FACTS + k]!
    const flags = fact(2)
    const read = (offset: number, length: number, scale: number) => {
      const result: number[] = []
      for (let k = 0; k < length; k += 1) result.push(values[row * VALUES + offset + k]! / scale)
      return result
    }
    const groups = (offset: number, length: number, step: number, scale: number) => {
      const result: number[][] = []
      for (let k = 0; k < length; k += step) result.push(read(offset + k, step, scale))
      return result
    }
    // Whoever looks through a whole rally wants to know where they stand, and not every joint.
    let uv: number[][] | undefined
    let xyz: number[][] | null | undefined
    return {
      id: fact(0) ? fact(0) - 1 : null,
      sourceId: fact(1),
      box: read(0, 4, 10),
      get uv() {
        return (uv ??= groups(4, 34, 2, 10))
      },
      get xyz() {
        if (xyz === undefined) xyz = flags & HAS.xyz ? groups(38, 51, 3, 1000) : null
        return xyz
      },
      ground: flags & HAS.ground ? read(89, 3, 1000) : null,
      foot: flags & HAS.foot ? read(92, 2, 10) : null,
      height: flags & HAS.height ? values[row * VALUES + 94]! / 1000 : null,
      prob: values[row * VALUES + 95]! / 1000,
      airborne: !!(flags & FLAG.airborne),
      ...(flags & FLAG.steadyKnown ? { steady: !!(flags & FLAG.steady) } : {}),
      ...(flags & FLAG.heldKnown ? { held: !!(flags & FLAG.held) } : {}),
      action: text(fact(3)) ?? '',
      detail: text(fact(4)) ?? '',
      body: text(fact(5)) ?? '',
      skill: text(fact(6)) ?? '',
    }
  }
  const frames = lazyList<Frame>(
    count,
    index => {
      const people: Person[] = []
      for (let row = first[index]!; row < first[index + 1]!; row += 1) people.push(personAt(row))
      return {
        people,
        phase: text(scenes[index * 3]!),
        group: text(scenes[index * 3 + 1]!),
        ball: scenes[index * 3 + 2] ? [0, 1, 2].map(axis => balls[index * 3 + axis]! / 1000) : null,
      }
    },
    KEPT,
  )
  lazy.add(frames)
  return { ...header, frames }
}
