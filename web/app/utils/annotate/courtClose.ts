import { COURT_LINES, project, type CourtMatrix, type Place } from '../court/courtFit'

/** A close look at one place of the picture, with the court drawn over it. */
export function drawCourtClose(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  look: {
    at: Place
    /** How much of the width of the picture is seen. */
    width: number
    matrix: CourtMatrix | null
    cross?: boolean
  },
) {
  const { videoWidth, videoHeight } = video
  const context = canvas.getContext('2d')
  if (!context || !videoWidth || !videoHeight) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const [width, height] = [
    Math.round(canvas.clientWidth * ratio),
    Math.round(canvas.clientHeight * ratio),
  ]
  if (!width || !height) return
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const zoom = width / (look.width * videoWidth)
  const at = { x: look.at.x * videoWidth, y: look.at.y * videoHeight }
  const place = (point: Place) => ({
    x: width / 2 + (point.x * videoWidth - at.x) * zoom,
    y: height / 2 + (point.y * videoHeight - at.y) * zoom,
  })
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.fillStyle = '#000'
  context.fillRect(0, 0, width, height)
  const corner = place({ x: 0, y: 0 })
  try {
    context.drawImage(video, corner.x, corner.y, videoWidth * zoom, videoHeight * zoom)
  } catch {
    return
  }
  if (look.matrix)
    for (const [color, thick] of [
      ['#0009', 3.5],
      ['#d8ff3d', 1.5],
    ] as const) {
      context.strokeStyle = color
      context.lineWidth = thick * ratio
      context.beginPath()
      for (const line of COURT_LINES) {
        const [from, to] = [project(look.matrix, line.from), project(look.matrix, line.to)]
        if (!from || !to) continue
        const [a, b] = [place(from), place(to)]
        context.moveTo(a.x, a.y)
        context.lineTo(b.x, b.y)
      }
      context.stroke()
    }
  if (!look.cross) return
  // The middle stays free: that is where the line has to be.
  const [x, y, gap] = [width / 2, height / 2, 7 * ratio]
  context.strokeStyle = '#ffb93d'
  context.lineWidth = 1.5 * ratio
  context.beginPath()
  context.moveTo(0, y)
  context.lineTo(x - gap, y)
  context.moveTo(x + gap, y)
  context.lineTo(width, y)
  context.moveTo(x, 0)
  context.lineTo(x, y - gap)
  context.moveTo(x, y + gap)
  context.lineTo(x, height)
  context.stroke()
}
