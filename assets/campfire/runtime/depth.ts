import * as T from 'three'
import type { FlameUniforms } from './flame.ts'

// Cache just the opaque bed and logs. No second draw of surrounding trees,
// figures or lights. Orthographic and perspective projection are both valid.
export function fireDepth(quality: string, solids: T.Group[], uniforms: FlameUniforms) {
  const scene = new T.Scene(),
    size = new T.Vector2()
  const material = new T.MeshDepthMaterial({ side: T.DoubleSide, colorWrite: false })
  const vp = new T.Matrix4(),
    last = new T.Matrix4(),
    pairs: [T.Mesh, T.Mesh<T.BufferGeometry, T.Material>][] = []
  let rt: T.WebGLRenderTarget | undefined,
    stale = true
  for (const group of solids)
    group.traverse((source) => {
      if (!(source instanceof T.Mesh)) return
      const copy = new T.Mesh(source.geometry, material)
      copy.matrixAutoUpdate = false
      scene.add(copy)
      pairs.push([copy, source])
    })
  function capture(renderer: T.WebGLRenderer | null, camera?: T.Camera, force = false) {
    if (!renderer || !camera) {
      uniforms.depthReady.value = false
      return
    }
    camera.updateWorldMatrix(true, false)
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const target = renderer.getRenderTarget()
    if (target) size.set(target.width, target.height)
    else renderer.getDrawingBufferSize(size)
    const scale = Math.min(1, (quality === 'high' ? 2048 : 1080) / Math.max(size.x, size.y))
    const w = Math.max(1, Math.round(size.x * scale)),
      h = Math.max(1, Math.round(size.y * scale))
    if (!rt) {
      const depthTexture = new T.DepthTexture(w, h)
      rt = new T.WebGLRenderTarget(w, h, { depthTexture, depthBuffer: true })
      depthTexture.name = 'Campfire · solid depth'
      uniforms.solids.value = depthTexture
    }
    if (rt.width !== w || rt.height !== h) {
      rt.setSize(w, h)
      stale = true
    }
    if (!last.equals(vp)) stale = true
    for (const solid of solids) solid.updateWorldMatrix(true, true)
    for (const [copy, source] of pairs) {
      copy.layers.mask = source.layers.mask
      let visible = source.visible && source.material.visible && source.layers.test(camera.layers)
      for (let parent = source.parent; parent && visible; parent = parent.parent) visible = parent.visible
      if (visible !== copy.visible || !copy.matrix.equals(source.matrixWorld)) stale = true
      copy.visible = visible
      copy.matrix.copy(source.matrixWorld)
      copy.matrixWorldNeedsUpdate = true
    }
    if (stale || force) {
      const auto = renderer.autoClear,
        face = renderer.getActiveCubeFace(),
        mip = renderer.getActiveMipmapLevel()
      try {
        renderer.autoClear = true
        renderer.setRenderTarget(rt)
        renderer.clearDepth()
        renderer.render(scene, camera)
        last.copy(vp)
        stale = false
      } finally {
        renderer.setRenderTarget(target, face, mip)
        renderer.autoClear = auto
      }
    }
    uniforms.depthReady.value = true
  }
  return {
    capture,
    dispose() {
      uniforms.solids.value = null
      rt?.dispose()
      material.dispose()
      scene.clear()
      pairs.length = 0
    },
  }
}
