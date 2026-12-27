import * as T from 'three'

const fullscreen = `
  varying vec2 tex;
  void main() {
    tex = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

// Paired linear taps approximate a Gaussian. Blurring two axes separately gives a single
// continuous falloff with the same width around the wrists, head and torso.
const blur = `
  varying vec2 tex;
  uniform vec2 stepUV;
  uniform sampler2D image;
  float pair(float distance) {
    vec2 offset = stepUV * distance;
    return texture2D(image, tex - offset).r + texture2D(image, tex + offset).r;
  }
  float coverage() {
    return 0.153 * texture2D(image, tex).r + 0.258 * pair(1.44)
           + 0.126 * pair(3.37) + 0.035 * pair(5.31) + 0.0045 * pair(7.25);
  }
`

/** Composite immediately after the main scene. The mask shares the posed vertices, never
 * the actor's material. No geometry is enlarged, so the glow stays centred through an orbit. */
export function createHalo(actor: T.SkinnedMesh) {
  const solid = new T.MeshBasicMaterial({ depthTest: false, depthWrite: false })
  const silhouette = new T.SkinnedMesh(actor.geometry, solid)
  silhouette.bindMode = actor.bindMode
  silhouette.bind(actor.skeleton, actor.bindMatrix)
  silhouette.frustumCulled = false
  silhouette.matrixAutoUpdate = false
  const maskScene = new T.Scene()
  maskScene.add(silhouette)

  // Keep a full-resolution cutout for the inner edge, then diffuse at lower resolution.
  const mask = new T.WebGLRenderTarget(1, 1, {
    format: T.RedFormat,
    samples: 4,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const horizontal = new T.WebGLRenderTarget(1, 1, { format: T.RedFormat, depthBuffer: false })
  const stepX = new T.Vector2()
  const stepY = new T.Vector2()
  const opacity = { value: 0 }
  const soften = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { image: { value: mask.texture }, stepUV: { value: stepX } },
    vertexShader: fullscreen,
    fragmentShader: blur + `void main() { gl_FragColor = vec4(coverage(), 0., 0., 1.); }`,
  })
  const rim = new T.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: { value: horizontal.texture },
      cutout: { value: mask.texture },
      stepUV: { value: stepY },
      tint: { value: new T.Color('#ebff94') },
      opacity,
    },
    vertexShader: fullscreen,
    fragmentShader:
      blur +
      `
      uniform sampler2D cutout;
      uniform vec3 tint;
      uniform float opacity;
      void main() {
        float outside = 1.0 - texture2D(cutout, tex).r;
        float glow = smoothstep(0.003, 0.39, coverage());
        gl_FragColor = vec4(tint, opacity * outside * glow);
        #include <colorspace_fragment>
      }
    `,
  })
  const pass = new T.Mesh(new T.PlaneGeometry(2, 2), soften)
  pass.frustumCulled = false
  const screen = new T.Scene()
  screen.add(pass)
  const size = new T.Vector2()
  const clearColor = new T.Color()

  function draw(renderer: T.WebGLRenderer, camera: T.Camera, strength: number) {
    if (!(strength > 0) || !actor.visible) return
    const prior = renderer.getRenderTarget()
    if (prior) size.set(prior.width, prior.height)
    else renderer.getDrawingBufferSize(size)
    const { x: w, y: h } = size
    if (!w || !h) return
    const f = Math.min(1, strength)
    const scale = Math.min(1, 300 / h)
    mask.setSize(w, h)
    horizontal.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
    const radius = h * (0.0017 + f * 0.0028)
    stepX.set(radius / w, 0)
    stepY.set(0, radius / h)
    opacity.value = 0.94 * f
    silhouette.matrix.copy(actor.matrixWorld)
    silhouette.matrixWorldNeedsUpdate = true
    const autoClear = renderer.autoClear
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(clearColor)
    try {
      renderer.autoClear = false
      renderer.setRenderTarget(mask)
      renderer.setClearColor(0x000000, 0)
      renderer.clear(true, false, false)
      renderer.render(maskScene, camera)
      renderer.setRenderTarget(horizontal)
      pass.material = soften
      renderer.render(screen, camera)
      renderer.setRenderTarget(prior)
      pass.material = rim
      renderer.render(screen, camera)
    } finally {
      renderer.setRenderTarget(prior)
      renderer.setClearColor(clearColor, alpha)
      renderer.autoClear = autoClear
    }
  }

  function dispose() {
    mask.dispose()
    horizontal.dispose()
    solid.dispose()
    soften.dispose()
    rim.dispose()
    pass.geometry.dispose()
  }
  return { draw, dispose }
}
