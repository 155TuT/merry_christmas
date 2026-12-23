import * as THREE from 'three'

// Only the strip of sky/shore visible from below the sea plane is needed.
// Keeping the reflected camera level makes angles in the BRDF inexpensive
// to convert to texture offsets, even when looking down from the snowbank.
export function createMirror(type: THREE.TextureDataType) {
  const camera = new THREE.PerspectiveCamera()
  const target = new THREE.WebGLRenderTarget(8, 8, {
    type,
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
    depthTexture: new THREE.DepthTexture(8, 8, THREE.UnsignedIntType),
  })
  target.texture.name = 'Reflected radiance'
  const vp = new THREE.Matrix4(),
    inverseRow = new THREE.Vector4()
  const fwd = new THREE.Vector3(),
    center = new THREE.Vector3()
  const clip = new THREE.Vector4(),
    corner = new THREE.Vector4()
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.055)
  const camPlane = new THREE.Plane()
  function reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera) {
    eye.getWorldDirection(fwd)
    const pitch = Math.asin(fwd.y)
    fwd.setY(0).normalize()
    camera.position.copy(eye.position)
    camera.position.y = -eye.position.y
    camera.lookAt(center.copy(camera.position).add(fwd))
    camera.near = eye.near
    camera.far = eye.far
    camera.updateMatrixWorld()
    const near = eye.near,
      half = THREE.MathUtils.degToRad(eye.fov * 0.5)
    const height = Math.tan(Math.min(1.19, Math.max(0.63, half - pitch + 0.15)))
    const width = (Math.tan(half) * eye.aspect * 1.2) / Math.max(0.8, Math.cos(pitch))
    const proj = camera.projectionMatrix
    proj.makePerspective(-width * near, width * near, height * near, -0.062 * near, near, eye.far)
    // Map the sea plane to the near clip plane (oblique near-plane clipping).
    // Without this the underside of the bank hides the boats and aurora.
    camPlane.copy(plane).applyMatrix4(camera.matrixWorldInverse)
    const { x, y, z } = camPlane.normal
    clip.set(x, y, z, camPlane.constant)
    const inv = camera.projectionMatrixInverse.copy(proj).invert()
    corner.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(inv)
    clip.multiplyScalar(2 / clip.dot(corner))
    const m = proj.elements
    m[2] = clip.x
    m[6] = clip.y
    m[10] = clip.z + 1
    m[14] = clip.w
    inv.copy(proj).invert()
    inverseRow.fromArray([inv.elements[3], inv.elements[7], inv.elements[11], inv.elements[15]])
    vp.multiplyMatrices(proj, camera.matrixWorldInverse)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
  }
  return { camera, target, vp, inverseRow, reflect }
}
