/** How a player catches the light: skin, hair, and cloth that has folds. */
import * as T from 'three'

/** What a part of a figure is made of, as the shader reads it. */
export const STUFF = { skin: 0, cloth: 1, hair: 2, rubber: 3 } as const
export type Stuff = keyof typeof STUFF

/** Folds are worked out in the T-pose, so that they stay on the shirt when it moves. */
const FOLDS = `
varying vec3 atRest;
varying float vStuff;
float wave(vec3 p){
  float a=sin(p.x*21.+sin(p.z*17.)*1.6+p.y*9.)*.5;
  float b=sin(p.z*34.+sin(p.x*26.+p.y*13.)*1.8)*.32;
  float c=sin((p.x+p.z)*61.+sin(p.y*43.))*.14;
  return a+b+c;
}
float strands(vec3 p){return sin(p.x*420.+sin(p.z*70.)*2.)*.6+sin(p.x*190.+p.z*40.)*.4;}
`

/** Skin and hair of one person, as shares of what the figure is painted with. */
export interface Look {
  skin: T.Color
  hair: T.Color
}
const PLAIN: Look = { skin: new T.Color(1, 1, 1), hair: new T.Color(1, 1, 1) }

/** Colours come from the corners. `print` lays a number over them in `ink`. */
export function fabric(print: T.Texture | null, ink: T.Color, look = PLAIN) {
  const finish = new T.MeshStandardMaterial({ map: print, vertexColors: true, roughness: 0.72 })
  finish.customProgramCacheKey = () => 'figure-' + !!finish.map
  finish.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      printInk: { value: ink },
      ownSkin: { value: look.skin },
      ownHair: { value: look.hair },
    })
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float stuff;\nvarying vec3 atRest;\nvarying float vStuff;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\natRest=position;vStuff=stuff;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform vec3 printInk,ownSkin,ownHair;${FOLDS}`,
      )
      .replace('#include <map_fragment>', '')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${finish.map ? 'diffuseColor.rgb=mix(diffuseColor.rgb,printInk,texture2D(map,vMapUv).a);' : ''}
        bool cloth=vStuff>.5&&vStuff<1.5,hair=vStuff>1.5&&vStuff<2.5;
        if(hair)diffuseColor.rgb*=ownHair*(1.+.22*strands(atRest));
        if(vStuff<.5)diffuseColor.rgb*=ownSkin;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor=cloth?1.:hair?.72:vStuff>2.5?.6:.82;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `if(cloth){
          float deep=wave(atRest)*.0042;
          vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
          vec3 a=cross(dy,normal),b=cross(normal,dx);
          float d=dot(dx,a);
          vec3 slope=sign(d)*(dFdx(deep)*a+dFdy(deep)*b);
          normal=normalize(abs(d)*normal-slope);
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// Light goes a little way through skin, and cloth has a soft nap.
        float edge=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
        outgoingLight+=diffuseColor.rgb*edge*(vStuff<.5?vec3(.13,.05,.03):vec3(.09));
        #include <opaque_fragment>`,
      )
  }
  return finish
}
