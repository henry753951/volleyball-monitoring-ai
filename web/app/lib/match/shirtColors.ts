import { DEFAULT_COLORS, type TeamColors } from '../stage/stageLink'

type Rgb = readonly [number, number, number]
const parse = (hex: string): Rgb =>
  [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb
const hex = (color: Rgb) =>
  `#${color
    .map(part =>
      Math.round(Math.min(255, Math.max(0, part)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
const apart = (left: Rgb, right: Rgb) =>
  Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2])
const light = ([r, g, b]: Rgb) => (0.299 * r + 0.587 * g + 0.114 * b) / 255

/** Black or white, whichever can be read on this colour. */
export const inkOn = (color: string) => (light(parse(color)) > 0.62 ? '#0b0d10' : '#ffffff')

/** The middle colour of a patch; a number or a fold in the shirt does not move it. */
export function medianColor(pixels: Uint8ClampedArray): Rgb | null {
  const channel = (from: number) => {
    const values: number[] = []
    for (let at = from; at < pixels.length; at += 4) values.push(pixels[at]!)
    return values.toSorted((left, right) => left - right)[values.length >> 1]
  }
  const [r, g, b] = [channel(0), channel(1), channel(2)]
  return r === undefined || g === undefined || b === undefined ? null : [r, g, b]
}
const SAME_SHIRT = 60
/** The shirt that most of a team wears: the libero has another one, and some boxes are wrong. */
export function commonShirt(colors: readonly Rgb[]): Rgb | null {
  let best: Rgb[] = []
  for (const color of colors) {
    const alike = colors.filter(other => apart(color, other) < SAME_SHIRT)
    if (alike.length > best.length) best = alike
  }
  if (best.length < 3) return null
  return [0, 1, 2].map(
    at => best.reduce((sum, color) => sum + color[at]!, 0) / best.length,
  ) as unknown as Rgb
}

/** The same colour, bright and clear enough for thin lines on a dark screen. */
export function screenColor(shirt: Rgb): string {
  const [r, g, b] = shirt.map(part => part / 255) as unknown as Rgb
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)]
  const chroma = most - least
  const lightness = (most + least) / 2
  // White, grey and black shirts have no colour that could be made clearer.
  if (chroma < 0.13) return lightness > 0.42 ? '#eef1f5' : '#8f99a6'
  const hue =
    (most === r
      ? ((g - b) / chroma + 6) % 6
      : most === g
        ? (b - r) / chroma + 2
        : (r - g) / chroma + 4) * 60
  const [s, l] = [0.78, Math.min(0.64, Math.max(0.55, lightness))]
  const strength = (1 - Math.abs(2 * l - 1)) * s
  const part = (n: number) => {
    const k = (n + hue / 30) % 12
    return 255 * (l - (strength / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return hex([part(0), part(8), part(4)])
}

const UNLIKE = 95
/** Two colours nobody mixes up, or null when the shirts were not seen well enough. */
export function kitsFrom(home: readonly Rgb[], away: readonly Rgb[]): TeamColors | null {
  const [one, two] = [commonShirt(home), commonShirt(away)]
  if (!one || !two) return null
  const kits = { home: screenColor(one), away: screenColor(two) }
  return apart(parse(kits.home), parse(kits.away)) < UNLIKE ? null : kits
}
export const isDefaultKit = (colors: TeamColors) =>
  colors.home === DEFAULT_COLORS.home && colors.away === DEFAULT_COLORS.away
