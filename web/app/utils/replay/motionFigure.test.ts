import { describe, expect, it } from 'vitest'
import { drawMotionFigure, type MotionFigureInput } from './motionFigure'

const frame: MotionFigureInput = {
  joints: Array.from({ length: 17 }, (_, i) => [-1 + (i % 2) * 0.2, 4.5, 2 - i * 0.1]),
  ground: [-1, 4.5, 0],
  ball: [0, 4.5, 2],
  trail: [],
  ballColor: '#f7cf47',
  angle: 0,
  skeleton: false,
  projection: false,
  zoom: 1,
  color: '#17acd2',
}

function render(changes: Partial<MotionFigureInput> = {}) {
  const balls: number[][] = []
  const dots: number[][] = []
  const strokes: string[] = []
  let saves = 0
  let clears = 0
  let path: number[] = []
  const gradient = () => ({ addColorStop() {} })
  const canvas = {
    clearRect() {
      clears++
    },
    save() {
      saves++
    },
    restore() {
      saves--
    },
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    strokeStyle: '',
    fillStyle: '',
    stroke() {
      strokes.push(this.strokeStyle)
    },
    beginPath() {
      path = []
    },
    ellipse(...args: number[]) {
      path = args
    },
    fill() {
      if (this.fillStyle === '#ffdc38') balls.push(path)
      if (this.fillStyle === '#cbfff4') dots.push(path)
    },
  }
  const ctx = new Proxy(canvas, {
    get(target, k) {
      return Reflect.get(target, k) ?? (() => {})
    },
  })
  drawMotionFigure(ctx as unknown as CanvasRenderingContext2D, 600, 380, { ...frame, ...changes })
  expect(saves).toBe(0)
  expect(clears).toBe(1)
  return { balls, dots, strokes }
}

describe('drawMotionFigure', () => {
  it('keeps a player beyond the end line centred and turns the view about their projection', () => {
    const side = render()
    expect(side.balls[0]![0]).toBeCloseTo(400)
    expect(render({ angle: 90 }).balls[0]![0]).toBeCloseTo(300)
    expect(render({ angle: 180 }).balls[0]![0]).toBeCloseTo(200)
    expect(render({ angle: 360 })).toEqual(side)
    expect(render({ zoom: 1.35 }).balls[0]![0]).toBeCloseTo(435)
  })
  it('clears stale poses without fabricating a missing ball, joint or footprint', () => {
    expect(render({ ball: null }).balls).toEqual([])
    expect(render({ ball: [NaN, 0, 1] }).balls).toEqual([])
    expect(render({ joints: frame.joints.slice(0, 16) }).strokes).toEqual([])
    expect(render({ ground: [] }).strokes).toEqual([])
  })
  it('toggles the skeleton and ground guide independently', () => {
    expect(render({ skeleton: true }).dots).toHaveLength(13)
    const projection = render({ projection: true })
    expect(projection.dots).toHaveLength(0)
    expect(projection.strokes).toContain('#69f7d5')
    expect(render().strokes).not.toContain('#69f7d5')
  })
  it('breaks the trail across gaps in the supplied samples', () => {
    const { strokes } = render({ trail: [[0, 0, 0], [0, 1, 1], [], [1, 2, 1]] })
    expect(strokes.filter(color => color === frame.ballColor)).toHaveLength(1)
  })
})
