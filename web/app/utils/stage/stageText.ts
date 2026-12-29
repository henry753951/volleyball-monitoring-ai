/** Widths of a text at 1px, in the narrowest and the widest cut of the stage typeface. */
export interface TextWidths {
  narrow: number
  wide: number
}
export interface FittedText {
  size: number
  stretch: number
  width: number
}

export const NARROWEST = 62
export const WIDEST = 125

/**
 * Makes a name fill its place: it first gets narrower letters, and only smaller ones when even
 * the narrowest are too wide.
 */
export function fitText(
  widths: TextWidths,
  size: number,
  width: number,
  widest = WIDEST,
): FittedText {
  const at = (stretch: number) =>
    widths.narrow + ((widths.wide - widths.narrow) * (stretch - NARROWEST)) / (WIDEST - NARROWEST)
  if (at(widest) * size <= width) return { size, stretch: widest, width: at(widest) * size }
  if (widths.narrow * size >= width)
    return { size: width / widths.narrow, stretch: NARROWEST, width }
  const slope = (widths.wide - widths.narrow) / (WIDEST - NARROWEST)
  const stretch = Math.floor(NARROWEST + (width / size - widths.narrow) / slope)
  return { size, stretch, width: at(stretch) * size }
}

/** A name too long to be read from the stands is told by its family name. */
export function shortName(name: string, most = 11) {
  return name.length > most ? (name.trim().split(/\s+/).at(-1) ?? name) : name
}

/** 「#8 Yeh En Hung」 as the number on the shirt and a name that can be read from the stands. */
export function playerLabel(label: string) {
  const shirt = /^#(\S+)(?:\s+|$)/.exec(label)
  return {
    number: shirt?.[1] ?? '',
    name: shortName(label.slice(shirt?.[0].length ?? 0), 18),
  }
}
