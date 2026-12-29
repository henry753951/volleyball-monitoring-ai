/** Light that can be seen in the air of the hall, and what the two teams throw on the floor. */
import * as T from 'three'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'
import type { HallMoment } from './show'
import type { Kits } from './signs'

const HIGH = 12.2
const LONGEST = 15

/** A cone that is bright at the lamp and gone before it reaches the players. */
function cone() {
  const shape = new T.CylinderGeometry(0.16, 1.9, LONGEST, 28, 1, true)
  shape.translate(0, -LONGEST / 2, 0)
  return shape
}

export function createBeams() {
  const group = new T.Group()
  const paint = (color: string) =>
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { ink: { value: new T.Color(color) }, power: { value: 1 } },
      vertexShader: `varying float down;varying vec3 out_;varying vec3 eye;
        void main(){down=-position.y/${LONGEST.toFixed(1)};vec4 at=modelViewMatrix*vec4(position,1.);
        out_=normalize(normalMatrix*normal);eye=normalize(-at.xyz);gl_Position=projectionMatrix*at;}`,
      fragmentShader: `uniform vec3 ink;uniform float power;varying float down;varying vec3 out_;varying vec3 eye;
        void main(){float soft=pow(abs(dot(normalize(out_),normalize(eye))),2.2);
        float fall=pow(1.-clamp(down,0.,1.),1.7)*smoothstep(0.,.03,down);
        gl_FragColor=vec4(ink*soft*fall*.2*power,1.);}`,
    })
  const inks = { left: paint('#8fb4ff'), right: paint('#8fb4ff'), hall: paint('#dfe9ff') }
  const shape = cone()
  const add = (x: number, z: number, toX: number, toZ: number, ink: T.ShaderMaterial) => {
    const beam = new T.Mesh(shape, ink)
    beam.position.set(HALF_LENGTH + x, HIGH, HALF_WIDTH + z)
    const way = new T.Vector3(toX - x, -HIGH, toZ - z).normalize()
    beam.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), way)
    group.add(beam)
  }
  for (const z of [-1, 1])
    for (const x of [-1, 1]) {
      const own = x < 0 ? inks.left : inks.right
      add(x * 13, z * 9.5, x * 6, z * 7, own)
      add(x * 9.5, z * 9.5, x * 10.5, z * 6.5, own)
      add(x * 3.2, z * 9.5, x * 2, z * 7.5, inks.hall)
    }
  const calm = {
    left: new T.Color('#8fb4ff'),
    right: new T.Color('#8fb4ff'),
    hall: new T.Color('#dfe9ff'),
  }
  function write(kits: Kits | undefined) {
    for (const side of ['left', 'right'] as const) {
      calm[side].set(kits?.[side] ?? '#8fb4ff').lerp(new T.Color('#dfe9ff'), 0.35)
    }
  }
  /** All lamps go over to the team that makes the point. */
  function take(point: HallMoment['point']) {
    const share = point?.strength ?? 0
    for (const name of ['left', 'right', 'hall'] as const) {
      const { ink, power } = inks[name].uniforms
      ;(ink!.value as T.Color).copy(calm[name])
      if (point) (ink!.value as T.Color).lerp(calm[point.side], share)
      power!.value = 1 + 2.4 * share
    }
  }
  return { group, write, take }
}
