/** What a polished floor at height 0 shows: the same scene, seen from under it. */
import * as T from 'three'

const SIZE = 640

export function createMirror() {
  let target: T.WebGLRenderTarget | undefined
  const below = new T.PerspectiveCamera()
  const uniforms = {
    glass: { value: null as T.Texture | null },
    glassView: { value: new T.Matrix4() },
    glassOn: { value: 0 },
  }
  const look = new T.Vector3()
  function draw(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    hidden: T.Object3D[],
  ) {
    const height = Math.max(1, Math.round(SIZE / camera.aspect))
    target ??= new T.WebGLRenderTarget(SIZE, height, { type: T.HalfFloatType })
    if (target.height !== height) target.setSize(SIZE, height)
    camera.getWorldDirection(look)
    below.position.copy(camera.position)
    below.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    look.add(camera.position)
    for (const v of [below.position, below.up, look]) v.y = -v.y
    below.lookAt(look)
    below.near = camera.near
    below.far = camera.far
    below.projectionMatrix.copy(camera.projectionMatrix)
    below.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
    below.updateMatrixWorld()
    uniforms.glassView.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(below.projectionMatrix)
      .multiply(below.matrixWorldInverse)
    const shown = hidden.map(item => item.visible)
    for (const item of hidden) item.visible = false
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(scene, below)
    renderer.setRenderTarget(before)
    hidden.forEach((item, i) => (item.visible = shown[i]!))
    uniforms.glass.value = target.texture
  }
  return { uniforms, draw }
}
