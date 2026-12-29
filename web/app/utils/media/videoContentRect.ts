interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Where the picture lies inside a player that is wider or higher than it. */
export function resolveVideoContentRect(
  viewport: Rect,
  videoWidth: number,
  videoHeight: number,
): Rect {
  if (videoWidth <= 0 || videoHeight <= 0 || viewport.width <= 0 || viewport.height <= 0)
    return viewport
  const videoAspect = videoWidth / videoHeight
  const viewportAspect = viewport.width / viewport.height
  if (viewportAspect > videoAspect) {
    const width = viewport.height * videoAspect
    return {
      x: viewport.x + (viewport.width - width) / 2,
      y: viewport.y,
      width,
      height: viewport.height,
    }
  }
  const height = viewport.width / videoAspect
  return {
    x: viewport.x,
    y: viewport.y + (viewport.height - height) / 2,
    width: viewport.width,
    height,
  }
}

// Court60 from volleyball_inference_sdk: ten semantic base anchors followed by
// five ordered samples for each clockwise perimeter edge. Keeping the exact
// provider topology is essential; interpreting these ids as the retired
// Court36 layout produces the large criss-cross chords seen in the overlay.
const COURT_DENSE_EDGE_BASE_PAIRS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [8, 9],
  [9, 0],
] as const

export const COURT_LINE_PATHS: ReadonlyArray<readonly number[]> = [
  ...COURT_DENSE_EDGE_BASE_PAIRS.map(([first, second], edgeIndex) => [
    first,
    ...Array.from({ length: 5 }, (_, offset) => 10 + edgeIndex * 5 + offset),
    second,
  ]),
  [1, 8],
  [2, 7],
  [3, 6],
]
