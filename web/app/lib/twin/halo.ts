import * as T from 'three'

const labels = new Map([
  ['attack', '扣球'],
  ['serve', '發球'],
  ['block', '攔網'],
  ['set', '舉球'],
  ['receive', '接球'],
  ['殺球', '扣球'],
  ['扣球', '扣球'],
  ['發球', '發球'],
  ['攔網', '攔網'],
  ['舉球', '舉球'],
  ['接發', '接發'],
  ['救球', '救球'],
])

/** The programme alone gets a single word, timed to the hold, not to the
 * source frame. Preserve the precise replay label when it is available. */
export function impactTitle(
  programme: boolean | undefined,
  hit: { group?: string; label?: string } | undefined,
  impact?: number,
) {
  if (!programme || impact == null || !hit) return
  const word = labels.get(hit.label ?? '') ?? labels.get(hit.group ?? '')
  if (!word) return
  const strength =
    T.MathUtils.smootherstep(impact, 0.15, 0.34) *
    (1 - T.MathUtils.smootherstep(impact, 0.49, 0.73))
  const shift =
    -0.035 * (1 - T.MathUtils.smootherstep(impact, 0.15, 0.37)) +
    0.016 * T.MathUtils.smootherstep(impact, 0.49, 0.73)
  return { word, strength, shift }
}

function lettering(word: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 480
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.translate(512, 240)
  ctx.transform(1, 0, -0.1, 1, 0, 0)
  ctx.font = '900 398px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#fff'
  ctx.fillText(word[0]!, -224, -8)
  ctx.fillText(word[1]!, 224, -8)
  return new T.CanvasTexture(canvas)
}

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
export function createHalo(actor: T.SkinnedMesh, ball?: T.Mesh) {
  const solid = new T.MeshBasicMaterial({ color: 0xff0000, depthTest: false, depthWrite: false })
  const silhouette = new T.SkinnedMesh(actor.geometry, solid)
  silhouette.bindMode = actor.bindMode
  silhouette.bind(actor.skeleton, actor.bindMatrix)
  silhouette.frustumCulled = false
  silhouette.matrixAutoUpdate = false
  const maskScene = new T.Scene()
  maskScene.add(silhouette)
  // Red supplies the player's outline. Green only protects the match ball
  // from the dimmer, so the ball never gets a second glow.
  const sphere = ball
    ? new T.Mesh(
        ball.geometry,
        new T.MeshBasicMaterial({ color: 0x00ff00, depthTest: false, depthWrite: false }),
      )
    : null
  if (sphere) {
    sphere.matrixAutoUpdate = false
    sphere.frustumCulled = false
    maskScene.add(sphere)
  }

  // Keep a full-resolution cutout for the inner edge, then diffuse at lower resolution.
  const mask = new T.WebGLRenderTarget(1, 1, {
    format: T.RGFormat,
    samples: 4,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const horizontal = new T.WebGLRenderTarget(1, 1, { format: T.RedFormat, depthBuffer: false })
  const stepX = new T.Vector2()
  const stepY = new T.Vector2()
  const opacity = { value: 0 }
  const dim = { value: 0 }
  const glyph = { value: null as T.CanvasTexture | null }
  const anchor = new T.Vector2()
  const span = new T.Vector2()
  const ink = { value: 0 }
  let word = ''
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
      dim,
    },
    vertexShader: fullscreen,
    fragmentShader:
      blur +
      `
      uniform sampler2D cutout;
      uniform vec3 tint;
      uniform float opacity;
      uniform float dim;
      void main() {
        vec2 foreground = texture2D(cutout, tex).rg;
        float outside = 1.0 - min(1.0,foreground.r+foreground.g);
        float glow = opacity * smoothstep(0.003, 0.39, coverage());
        float alpha = glow + (1.0 - glow) * dim;
        gl_FragColor = vec4(tint, outside * alpha);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= glow/max(alpha,0.0001);
      }
    `,
  })
  // The stadium sky leaves the depth buffer clear. Draw one small quad at
  // the far plane, so every player and the ball occlude it without a second
  // pass over the squad's skinned geometry.
  const wall = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: T.LessEqualDepth,
    uniforms: { glyph, ink, anchor: { value: anchor }, span: { value: span } },
    vertexShader: `
      varying vec2 tex;
      uniform vec2 anchor;
      uniform vec2 span;
      void main(){
        tex = uv;
        gl_Position = vec4(2.0*anchor-1.0+position.xy*span, 1.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 tex;
      uniform sampler2D glyph;
      uniform float ink;
      void main(){
        gl_FragColor = vec4(0.89,0.97,1.0,ink*texture2D(glyph,tex).a);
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

  function draw(
    renderer: T.WebGLRenderer,
    camera: T.Camera,
    strength: number,
    title?: ReturnType<typeof impactTitle>,
    torso?: T.Vector3,
  ) {
    if (title) strength = title.strength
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
    opacity.value = (title ? 0.41 : 0.94) * f
    dim.value = title ? 0.48 * f : 0
    if (sphere && ball) {
      sphere.visible = !!title && ball.visible && ball.parent?.visible !== false
      sphere.matrix.copy(ball.matrixWorld)
      sphere.matrixWorldNeedsUpdate = true
    }
    ink.value = 0
    if (title && torso) {
      if (word !== title.word) {
        glyph.value?.dispose()
        glyph.value = lettering(title.word)
        word = title.word
      }
      if (glyph.value) {
        const width = Math.min(0.59, (0.66 * h) / w) * (0.96 + 0.04 * f)
        span.set(width, (((width * w) / h) * 480) / 1024)
        anchor.set(
          T.MathUtils.clamp((torso.x + 1) / 2 + title.shift, width / 2, 1 - width / 2),
          T.MathUtils.clamp((torso.y + 1) / 2 + 0.285, 0.735, 0.795) + title.shift * 0.6,
        )
        ink.value = 0.34 * f
      }
    }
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
      if (ink.value > 0) {
        pass.material = wall
        renderer.render(screen, camera)
      }
    } finally {
      renderer.setRenderTarget(prior)
      renderer.setClearColor(clearColor, alpha)
      renderer.autoClear = autoClear
    }
  }

  function dispose() {
    glyph.value?.dispose()
    mask.dispose()
    horizontal.dispose()
    solid.dispose()
    sphere?.material.dispose()
    soften.dispose()
    rim.dispose()
    wall.dispose()
    pass.geometry.dispose()
  }
  return { draw, dispose }
}
