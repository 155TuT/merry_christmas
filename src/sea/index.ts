import * as THREE from 'three'
import { createMirror } from './mirror.ts'
import { seaVertex, seaFragment } from './surface.glsl.ts'
import { createPhaseUniform, bands, updateDrift } from './waves.ts'
import { driftAt, windAt, meanSpeed } from '../weather/wind.ts'
export { seaLevel } from './waves.ts'

// A camera-aligned grid with a dense inner band for hull contact and
// logarithmically spaced rings past the jetty. Coordinates of the wave
// field are in world space so the surface stays put as the camera moves.
function seaGrid(cols: number, rows: number) {
  const xyz = new Float32Array((cols + 1) * (rows + 1) * 3)
  const ix = new Uint32Array(cols * rows * 6)
  let k = 0,
    j = 0
  for (let y = 0; y <= rows; y++) {
    const t = y / rows
    const depth = t <= 0.8 ? 4 + 85 * t : 72 * Math.pow(98, (t - 0.8) / 0.2)
    for (let x = 0; x <= cols; x++) {
      const u = (2 * x) / cols - 1
      xyz[k++] = (u + 0.62 * u * u * u) * depth * 1.23
      xyz[k++] = 0
      xyz[k++] = depth
      const a = y * (cols + 1) + x,
        b = a + cols + 1
      if (y < rows && x < cols) {
        ix[j++] = a
        ix[j++] = a + 1
        ix[j++] = b
        ix[j++] = b
        ix[j++] = a + 1
        ix[j++] = b + 1
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(xyz, 3))
  geo.setIndex(new THREE.BufferAttribute(ix, 1))
  return geo
}

interface SeaInputs {
  type: THREE.TextureDataType
  field: THREE.Texture
  floats: readonly { mesh: THREE.Object3D; length: number; beam: number }[]
  bed: THREE.Texture
}

export function createSea({ type, field, floats, bed }: SeaInputs) {
  const mirror = createMirror(type)
  // Only potentially submerged objects enter this buffer. Rigging and
  // railings must never be sampled by rays that have entered the water.
  const target = new THREE.WebGLRenderTarget(8, 8, {
    type,
    depthTexture: new THREE.DepthTexture(8, 8, THREE.UnsignedIntType),
  })
  target.texture.name = 'Seabed, rocks and hulls before refraction'
  const keels = floats.map(() => new THREE.Vector4())
  const drift = new Float32Array(2 * bands.length),
    travel = new THREE.Vector3()
  const uniforms = {
    uShelf: { value: target.texture },
    uDepth: { value: target.depthTexture },
    uBed: { value: bed },
    uReflection: { value: mirror.target.texture },
    uReflectDepth: { value: mirror.target.depthTexture },
    uTexel: { value: new THREE.Vector2() },
    uGlow: { value: 0.65 },
    uPhase: createPhaseUniform(),
    uDrift: { value: drift },
    uRipple: { value: 0 },
    uGust: { value: 1 },
    uMirrorVP: { value: mirror.vp },
    uInvDepth: { value: mirror.inverseRow },
    uField: { value: field },
    uNearFar: { value: new THREE.Vector2() },
    uForward: { value: new THREE.Vector2() },
    uKeel: { value: keels },
    uBeam: { value: new THREE.Vector3(...floats.map((f) => f.beam)) },
    uVP: { value: new THREE.Matrix4() },
    uSharpness: { value: 0 },
  }
  const material = new THREE.ShaderMaterial({
    name: 'Norwegian Sea',
    uniforms,
    vertexShader: seaVertex,
    fragmentShader: seaFragment,
  })
  const grids = [seaGrid(100, 100), seaGrid(188, 154), seaGrid(320, 220)]
  const mesh = new THREE.Mesh(grids[2], material)
  mesh.frustumCulled = false
  mesh.name = 'Displaced water surface'
  // Late opaque draw. Retain individual foreground MSAA depth samples
  // even on pixels where the line is thinner than one whole pixel.
  mesh.renderOrder = 800
  const direction = new THREE.Vector3()
  function resize(w: number, h: number, quality: number) {
    mesh.geometry = grids[quality]
    target.setSize(w, h)
    const width = Math.min([800, 1380, 2160][quality], Math.ceil(w * [0.65, 0.8, 0.92][quality]))
    mirror.target.setSize(width, Math.ceil(Math.min(1380, (h * 0.63 * width) / w)))
    uniforms.uSharpness.value = Math.log2(width / 1240)
    uniforms.uTexel.value.set(1 / w, 1 / h)
  }
  function update(camera: THREE.PerspectiveCamera, seconds: number, glow: number) {
    // In each hull's local frame, the long axis is +Z towards shore.
    // The shadow and short wake follow the animated hull including yaw.
    for (let i = 0; i < floats.length; i++) {
      const body = floats[i],
        m = body.mesh.matrixWorld.elements
      const h = 0.5 * body.length
      keels[i].set(m[12] + m[8] * h, m[14] + m[10] * h, m[12] - m[8] * h, m[14] - m[10] * h)
    }
    camera.getWorldDirection(direction)
    uniforms.uForward.value.set(direction.x, direction.z).normalize()
    uniforms.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    uniforms.uPhase.update(seconds)
    uniforms.uRipple.value = (12 * seconds) % (2 * Math.PI)
    // Each axis repeats after a full tile. Keep spatial derivatives intact
    // by wrapping the uniform offset, never the varying texture coordinate.
    updateDrift(driftAt(seconds, travel), drift)
    // The very short waves adjust first, while longer swells coast on.
    uniforms.uGust.value = 0.76 + (0.24 * windAt(seconds - 0.36, travel).length()) / meanSpeed
    uniforms.uGlow.value = glow
    uniforms.uNearFar.value.set(camera.near, camera.far)
  }
  return { target, mesh, mirror, resize, update }
}
