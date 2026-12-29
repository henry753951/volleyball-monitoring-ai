import * as T from 'three'

/** A single alpha texture for projected body weight and contact at each shoe. */
function falloff() {
  const size = 48
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const x = (((i % size) + 0.5) / size) * 2 - 1
    const z = ((Math.floor(i / size) + 0.5) / size) * 2 - 1
    const value = Math.max(0, 1 - x * x - z * z)
    pixels.set([255, 255, 255, Math.round(value * value * 255)], i * 4)
  }
  const texture = new T.DataTexture(pixels, size, size)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** One draw call for a whole team. The actor and their shadow share the same final
 * translation, including camera registration, without moving the canonical track. */
export function createShadows(capacity: number) {
  const count = capacity * 3
  const geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const density = new T.InstancedBufferAttribute(new Float32Array(count), 1)
  geometry.setAttribute('density', density)
  const material = new T.MeshBasicMaterial({
    map: falloff(),
    color: '#08172d',
    transparent: true,
    depthWrite: false,
  })
  material.onBeforeCompile = shader => {
    shader.vertexShader =
      'attribute float density; varying float shadeAlpha;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nshadeAlpha=density;',
      )
    shader.fragmentShader =
      'varying float shadeAlpha;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'diffuseColor.a*=shadeAlpha;\n#include <opaque_fragment>',
      )
  }
  const mesh = new T.InstancedMesh(geometry, material, count)
  mesh.name = 'contact-shadows'
  mesh.frustumCulled = false
  mesh.count = 0
  const matrix = new T.Matrix4()
  function place(x: number, z: number, width: number, depth: number, alpha: number) {
    if (mesh.count >= count) return
    density.setX(mesh.count, alpha)
    mesh.setMatrixAt(mesh.count++, matrix.makeScale(width, 1, depth).setPosition(x, 0.009, z))
  }
  function reset() {
    mesh.count = 0
    mesh.instanceMatrix.needsUpdate = true
    density.needsUpdate = true
  }
  function add(position: T.Vector3, joints?: number[][] | null, ground?: number[] | null) {
    const { x, y, z } = position
    const left = joints?.[15],
      right = joints?.[16]
    const ankle = (foot: number[] | undefined) => (foot?.[2] ?? 0.09) + y
    const lift = T.MathUtils.clamp(Math.min(ankle(left), ankle(right)) - 0.09, 0, 1)
    // The overhead key casts slightly away from the player's centre as they rise.
    place(x - 0.14 * lift, z + 0.07 * lift, 1.42 + lift, 0.86 + lift, 0.2 - 0.12 * lift)
    if (!ground || !left || !right) return
    for (const foot of [left, right]) {
      const weight = 1 - T.MathUtils.smoothstep(ankle(foot), 0.09, 0.42)
      if (weight <= 0) continue
      place(
        x + foot[0]! - ground[0]!,
        z + foot[1]! - ground[1]!,
        0.34 + 0.2 * weight,
        0.28 + 0.11 * weight,
        0.56 * weight,
      )
    }
  }
  function dispose() {
    material.map?.dispose()
    mesh.dispose()
    material.dispose()
    geometry.dispose()
  }
  return { mesh, reset, add, dispose }
}
