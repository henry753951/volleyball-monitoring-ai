/** The hall answers the play: its screens tell the speed, its floor lights up where the ball is
 * played and where it comes down, and the team that wins the point takes the lamps.
 *
 * Everything follows from the picture that is shown, so a pause, slow motion or a jump back always
 * gives the same hall. */
import * as T from 'three'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'

type Side = 'left' | 'right'
export interface HallCue {
  /** Seconds in the clip. */
  at: number
  side: Side
  /** Where on the court it happens, in metres from the middle, y away from the viewer. */
  spot: { x: number; y: number } | null
  /** On the screens, such as a speed. */
  words: string | null
  /** The ball is down and the point is made. */
  point?: boolean
}
export interface HallShow {
  fps: number
  cues: readonly HallCue[]
}

export const WORDS_S = 2.4
export const RIPPLE_S = 1.1
export const POINT_S = 3.2
const RIPPLES = 3

const fade = (since: number, lasts: number) =>
  since < 0 || since > lasts ? 0 : Math.min(1, since * 8, ((lasts - since) / lasts) * 2.5)

/** What of the show can be seen at a picture. */
export function hallMoment({ fps, cues }: HallShow, frame: number) {
  const now = frame / fps
  const past = cues.filter(cue => cue.at <= now)
  const said = past.findLast(cue => cue.words)
  const won = past.findLast(cue => cue.point)
  return {
    words:
      said && now - said.at < (said.point ? POINT_S : WORDS_S)
        ? {
            text: said.words!,
            side: said.side,
            since: now - said.at,
            point: Boolean(said.point),
          }
        : null,
    point: won ? { side: won.side, strength: fade(now - won.at, POINT_S) } : null,
    ripples: past
      .filter(cue => cue.spot && now - cue.at < (cue.point ? RIPPLE_S * 1.6 : RIPPLE_S))
      .slice(-RIPPLES)
      .map(cue => ({
        x: cue.spot!.x + HALF_LENGTH,
        z: HALF_WIDTH - cue.spot!.y,
        side: cue.side,
        since: now - cue.at,
        strong: Boolean(cue.point),
      })),
  }
}
export type HallMoment = ReturnType<typeof hallMoment>

/** The floor as a field of lamps: rings of lit tiles run out from a touch. */
export function createRipples() {
  const spots = Array.from({ length: RIPPLES }, () => new T.Vector4(0, 0, -1, 0))
  const inks = Array.from({ length: RIPPLES }, () => new T.Color())
  const mesh = new T.Mesh(
    new T.PlaneGeometry(32, 22),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { spots: { value: spots }, inks: { value: inks } },
      vertexShader:
        'varying vec2 on;void main(){vec4 at=modelMatrix*vec4(position,1.);on=at.xz;gl_Position=projectionMatrix*viewMatrix*at;}',
      fragmentShader: `uniform vec4 spots[${RIPPLES}];uniform vec3 inks[${RIPPLES}];varying vec2 on;
        void main(){vec3 light=vec3(0.);vec2 tile=(floor(on*2.5)+.5)/2.5;vec2 in_=abs(fract(on*2.5)-.5);
        float gap=1.-smoothstep(.4,.47,max(in_.x,in_.y));
        for(int i=0;i<${RIPPLES};i++){vec4 s=spots[i];if(s.z<0.)continue;
          float big=s.w>.5?1.6:1.;float t=s.z/(${RIPPLE_S.toFixed(2)}*big);float out_=1.-pow(1.-t,2.2);
          float far=distance(tile,s.xy),wide=(s.w>.5?6.2:2.4)*out_;
          float ring=exp(-pow((far-wide)/(.32+.5*out_),2.))*(1.-t);
          float core=exp(-pow(distance(on,s.xy)/(s.w>.5?.95:.5),2.))*pow(1.-t,2.);
          light+=inks[i]*(ring*gap*(s.w>.5?.85:.5)+core*(s.w>.5?1.1:.6));}
        gl_FragColor=vec4(light,1.);}`,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(HALF_LENGTH, 0.012, HALF_WIDTH)
  mesh.visible = false
  function update(ripples: HallMoment['ripples'], kits: Record<Side, string>) {
    mesh.visible = ripples.length > 0
    spots.forEach((spot, index) => {
      const ripple = ripples[index]
      if (!ripple) return void spot.setZ(-1)
      spot.set(ripple.x, ripple.z, ripple.since, ripple.strong ? 1 : 0)
      // White would be lost on the bright floor, and a dark kit as well.
      inks[index]!.set(kits[ripple.side]).lerp(new T.Color('#ffffff'), 0.25)
    })
  }
  return { mesh, update }
}
