// Adapted from henry753951/volley-sim2real, web/src/features/lab/court, revision eef23f6.
/** How a player catches the light: flat faces in soft steps, and a thin edge. */
import * as T from 'three'

/** How much a player steps back. `quiet` makes a flat dark figure, `glow` adds
 * the bright edge of a hologram. Both go from 0 to 1. */
export type Tone = { quiet: number; glow: number }
export type Tones = { [K in keyof Tone]: T.IUniform<number> }

/** How bright the lamps of the hall make everybody. 1 is the light of the page. */
export const lampLight = { value: 1 }

/** Colours come from the corners. `print` lays a number over them in `ink`. */
export function matte(print: T.Texture | null, ink: T.Color, tone: Tones) {
  const finish = new T.MeshLambertMaterial({ map: print, vertexColors: true, flatShading: true })
  finish.customProgramCacheKey = () => 'figure-' + !!finish.map
  finish.onBeforeCompile = shader => {
    shader.uniforms.courtQuiet = tone.quiet
    shader.uniforms.courtGlow = tone.glow
    shader.uniforms.printInk = { value: ink }
    shader.uniforms.courtLamp = lampLight
    shader.fragmentShader =
      'uniform float courtQuiet, courtGlow, courtLamp;\nuniform vec3 printInk;\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', '')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        ${finish.map ? 'diffuseColor.rgb=mix(diffuseColor.rgb,printInk,texture2D(map,vMapUv).a);' : ''}`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        vec3 toEye=normalize(vViewPosition);
        vec3 daylight=normalize(mat3(viewMatrix)*vec3(.45,1.,-.22));
        vec3 aside=normalize(mat3(viewMatrix)*vec3(-.86,.12,.50));
        float band=.56+.44*smoothstep(-.6,.85,dot(daylight,normal))+
            .14*smoothstep(-.8,.8,dot(aside,normal));
        vec3 shade=mix(vec3(.77,.86,1.),vec3(1.04,1.,.95),smoothstep(.55,1.,band));
        float edge=clamp(1.-abs(dot(normal,toEye)),0.,1.);
        vec3 paint=diffuseColor.rgb;
        // Use the court's up direction, even as the camera orbits or pitches down.
        float up=dot(normal,mat3(viewMatrix)*vec3(0.,1.,0.));
        vec3 bounce=vec3(.095,.052,.027)*smoothstep(-.1,.92,-up);
        float rim=edge*edge*edge*smoothstep(-.45,.82,dot(aside,normal));
        outgoingLight=paint*(band*shade+bounce);
        outgoingLight+=(.012+paint*.075)*edge*edge*smoothstep(.0,.6,up);
        outgoingLight+=(vec3(.025,.052,.075)+paint*.09)*rim;
        outgoingLight*=courtLamp;
        // Compress only the brightest values, preserving hue and white fabric folds.
        float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
        float above=max(peak-.80,0.);
        outgoingLight*=1.-(above-above/(1.+3.4*above))/max(peak,.80);
        if(courtQuiet>0.){
          vec3 figure=vec3(.012,.05,.085)+courtGlow*vec3(.10,.46,.58)*edge*edge*edge;
          outgoingLight=mix(outgoingLight,figure,courtQuiet);
        }
        #include <opaque_fragment>`,
        )
  }
  return finish
}
