const PHONE_PX = 500

/**
 * A phone, however it is held. Its pictures are small and Safari starts a page anew that takes too
 * much memory, so it gets a film and drawings of half the size. A small window of a computer is none.
 */
export function smallScreen() {
  return (
    typeof window !== 'undefined' &&
    typeof screen !== 'undefined' &&
    Math.min(screen.width, screen.height) > 0 &&
    Math.min(screen.width, screen.height) <= PHONE_PX
  )
}
/** How wide a drawing over the film is at most, in real points. */
export const drawingWidth = () => (smallScreen() ? 960 : 1920)
