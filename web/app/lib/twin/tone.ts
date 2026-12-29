/** The colours of a camera instead of those of a screen: bright things lose colour, not shape. */
import * as T from 'three'

const EMPTY = /vec3 CustomToneMapping\(\s*vec3 color\s*\)\s*\{\s*return color;\s*\}/
const CONTRAST = 1.34
const COLOUR = 1.12

/** Three leaves one tone mapping to be filled in; ours is AgX with more contrast. */
export function filmTone(renderer: T.WebGLRenderer) {
  const chunk = T.ShaderChunk.tonemapping_pars_fragment
  if (EMPTY.test(chunk))
    T.ShaderChunk.tonemapping_pars_fragment = chunk.replace(
      EMPTY,
      `vec3 CustomToneMapping(vec3 color){
        vec3 seen=pow(max(AgXToneMapping(color),0.),vec3(${CONTRAST}));
        return max(mix(vec3(dot(seen,vec3(.2126,.7152,.0722))),seen,${COLOUR}),0.);
      }`,
    )
  renderer.toneMapping = T.CustomToneMapping
  renderer.toneMappingExposure = 1.5
}
