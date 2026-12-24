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
