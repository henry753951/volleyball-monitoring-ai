/** What the people are made of. Everything is matt: a camera in a hall sees no shine on them. */
import * as T from 'three'

/** Clothes lie less than a finger over the skin; their depth is taken nearer by as much. */
const nearer = (metres: string) => `#include <project_vertex>
  float lift=${metres};
  vec4 closer=projectionMatrix*vec4(mvPosition.xyz*(1.-lift/max(.3,-mvPosition.z)),1.);
  gl_Position.z=closer.z/closer.w*gl_Position.w;`
/** By the place in the picture: skin, shirt, pads and sleeves, shorts, shoes. */
const CLOTHES = `uv.y<.5?0.:
  uv.x<.6445?(uv.y>.8906?(uv.x>.3223?.010:.016):mix(.016,.040,smoothstep(.74,.84,uv.y))):
  uv.y<.7539?mix(-.034,.009,smoothstep(.535,.65,uv.y)):.008`

function picture(image: ImageBitmap, space: T.ColorSpace, anisotropy: number) {
  const texture = new T.Texture(image)
  texture.flipY = false
  texture.colorSpace = space
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

/** Folds and seams as slopes; the third channel says how rough a place is. */
export const relief = (image: ImageBitmap) => picture(image, T.NoColorSpace, 4)

export function bodyMatter(map: T.Texture, folds: T.Texture) {
  const matter = new T.MeshStandardMaterial({
    map,
    normalMap: folds,
    normalScale: new T.Vector2(1, -1),
    side: T.DoubleSide,
    shadowSide: T.BackSide,
  })
  matter.customProgramCacheKey = () => 'person'
  matter.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', nearer(CLOTHES))
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `vec3 fold=texture2D(normalMap,vNormalMapUv).xyz;
        bool onSkin=vNormalMapUv.y<.5005;
        bool eye=onSkin&&fold.z<.2&&vNormalMapUv.x>.79&&vNormalMapUv.y>.25&&vNormalMapUv.y<.332;
        float roughnessFactor=eye?.25:onSkin?.68:vNormalMapUv.x>.6445&&vNormalMapUv.y>.7539?.75:.95;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 slope=vec3((fold.xy*2.-1.)*normalScale,0.);
        slope.z=sqrt(max(.05,1.-dot(slope.xy,slope.xy)));
        normal=normalize(tbn*slope);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        material.specularColor=vec3(eye?.04:onSkin?.022:.018);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// Light goes a little way through skin, and cloth has a soft nap.
        float edge=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
        outgoingLight+=diffuseColor.rgb*edge*(onSkin?vec3(.12,.05,.03):vec3(.1));
        #include <opaque_fragment>`,
      )
  }
  return matter
}

/** The picture holds how light a strand is and, as cover, where hair ends. */
export function hairMatter(image: ImageBitmap, dye: string) {
  const matter = new T.MeshStandardMaterial({
    map: picture(image, T.NoColorSpace, 8),
    color: dye,
    roughness: 0.8,
    alphaTest: 0.2,
    alphaToCoverage: true,
    // Cover thins out the hair, never the picture: the film would shine through.
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.ZeroFactor,
    blendSrcAlpha: T.OneFactor,
    blendDstAlpha: T.OneFactor,
    side: T.DoubleSide,
    shadowSide: T.BackSide,
  })
  matter.customProgramCacheKey = () => 'hair'
  matter.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tag;\nvarying float vTag;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTag=tag;')
      .replace('#include <project_vertex>', nearer('.014'))
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTag;')
      .replace(
        '#include <map_fragment>',
        `vec4 strand=texture2D(map,vMapUv);
        // Between the eyelids lies no hair but the lashes, which are always dark.
        bool lash=vTag>.5&&vTag<1.5;
        diffuseColor.rgb=lash?vec3(.01):diffuseColor.rgb*(.35+2.4*strand.r*strand.r);
        diffuseColor.a=strand.a;`,
      )
  }
  return matter
}
