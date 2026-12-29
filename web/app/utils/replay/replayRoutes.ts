import type { ReplayPath } from '~/lib/coach/coachDomain'
import type { CanonicalCourtPoint } from '../court/courtFloor'

export interface ReplayRoute {
  id: string
  /** Place in the list of routes of the rally. */
  index: number
  /** The touch it starts with. */
  startId: string
  endId: string
  startFrame: number | null
  endFrame: number | null
  from: CanonicalCourtPoint
  to: CanonicalCourtPoint
}

/** Routes with both ends known, in canonical court positions that are never clamped. */
export function replayRoutes(paths: readonly ReplayPath[]): ReplayRoute[] {
  return paths.flatMap((path, index) => {
    const from = path.start_court_positions[0]?.court_pos
    const to = path.end_court_positions[0]?.court_pos
    if (!from || !to) return []
    return [
      {
        id: path.id,
        index,
        startId: path.start_key_point_id,
        endId: path.end_key_point_id,
        startFrame: path.start_frame_index === null ? null : Number(path.start_frame_index),
        endFrame: path.end_frame_index === null ? null : Number(path.end_frame_index),
        from,
        to,
      },
    ]
  })
}

/** The route that is being played; the first one before the serve, the last one at the end. */
export function routeAt(routes: readonly ReplayRoute[], frame: number) {
  let current = routes.length ? 0 : -1
  routes.forEach((route, index) => {
    if (route.startFrame !== null && route.startFrame <= frame) current = index
  })
  return current
}

export function routeProgress(route: ReplayRoute, frame: number) {
  const { startFrame, endFrame } = route
  if (startFrame === null || endFrame === null) return 0
  if (endFrame <= startFrame) return 1
  return Math.max(0, Math.min(1, (frame - startFrame) / (endFrame - startFrame)))
}

interface Point {
  x: number
  y: number
}
/** A slight bend, in centimetres of the court, so that a ball played back does not hide its way. */
export function routeCurve(from: Point, to: Point, index: number) {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const length = Math.max(1, Math.hypot(dx, dy))
  const bend = Math.min(110, Math.max(36, length * 0.09)) * (index % 2 ? -1 : 1)
  return {
    from,
    control: {
      x: (from.x + to.x) / 2 - (dy / length) * bend,
      y: (from.y + to.y) / 2 + (dx / length) * bend,
    },
    to,
  }
}
export type RouteCurve = ReturnType<typeof routeCurve>

export function pointOnCurve({ from, control, to }: RouteCurve, share: number): Point {
  const rest = 1 - share
  const mix = (key: 'x' | 'y') =>
    rest * rest * from[key] + 2 * rest * share * control[key] + share * share * to[key]
  return { x: mix('x'), y: mix('y') }
}

export const curvePath = ({ from, control, to }: RouteCurve) =>
  `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`
