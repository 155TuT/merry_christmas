import * as T from 'three'

import type { Abies } from './fir.ts'
import type { treeLights } from './fir-lights.ts'

type FirMesh = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>

export function isFirMesh(node: T.Object3D | undefined): node is FirMesh {
  return node instanceof T.Mesh && node.material instanceof T.MeshStandardMaterial
}

function whiteVertices(mesh: FirMesh) {
  const white = new Float32Array(mesh.geometry.attributes.position.count * 3).fill(1)
  mesh.geometry.setAttribute('color', new T.BufferAttribute(white, 3))
  mesh.material.vertexColors = true
}

// The Abies asset normally compiles its pendulum sign and translucency
// into each material. Lift those two constants into uniforms so cotton,
// velvet and straw can share the same program, as can berries and bells.
// Keep the original equations, including the depth pass and wind clock.
function hangingMaterial(m: T.Material) {
  const prepare = m.onBeforeCompile
  m.onBeforeCompile = (shader, renderer) => {
    prepare.call(m, shader, renderer)
    const pendant = shader.vertexShader.includes('#define FIR_PENDANT')
    shader.uniforms.firDirection = { value: pendant ? -1 : 1 }
    shader.vertexShader =
      'uniform float firDirection;\n' +
      shader.vertexShader
        .replace('#define FIR_PENDANT', '')
        .replace(/#ifdef FIR_PENDANT\s+angle \*= -1\.;\s+#endif/, 'angle *= firDirection;')
    shader.fragmentShader =
      'uniform float firScatter;\n' +
      shader.fragmentShader.replace(
        /([\d.]+) \* directLight.color \* RECIPROCAL_PI \* scatterThrough/,
        (_, value) => {
          shader.uniforms.firScatter = { value: Number(value) }
          return 'firScatter * directLight.color * RECIPROCAL_PI * scatterThrough'
        },
      )
  }
  m.customProgramCacheKey = () => 'abies-ornaments-1'
}

// Use a single neutral sampler for missing maps. A zero tangent scale
// leaves untextured surfaces flat. The tiny positive diffuse roughness
// selects Three's common cloth program without changing the finish.
export function shareFirPrograms(tree: Abies, lights: ReturnType<typeof treeLights>) {
  const white = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
  white.needsUpdate = true
  const mapped = (m: T.MeshStandardMaterial) => {
    m.map ??= white
    m.roughnessMap ??= white
    if (!m.normalMap) {
      m.normalMap = white
      m.normalScale.set(0, 0)
    }
  }
  // The basket ends at 30.4 cm, below the 32 cm rigid root zone.
  const stem = tree.parts.fir.getObjectByName('abies-bark')
  if (!isFirMesh(stem)) throw new Error('Missing fir stem')
  for (const mesh of [stem, ...tree.parts.crate.children.filter(isFirMesh)]) {
    const m = mesh.material
    mapped(m)
    m.onBeforeCompile = stem.material.onBeforeCompile
    m.customProgramCacheKey = stem.material.customProgramCacheKey
  }
  const seen = new Set<T.MeshStandardMaterial>()
  for (const mesh of [...tree.parts.ornaments.children, ...tree.parts.ginkgo.children]) {
    if (!isFirMesh(mesh)) continue
    const { material: m, geometry } = mesh
    if (mesh.userData.botanical === 'ginkgo') continue
    if (!geometry.hasAttribute('uv')) {
      const uv = new Float32Array(geometry.attributes.position.count * 2)
      geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
    }
    if (seen.has(m)) continue
    seen.add(m)
    mapped(m)
    if (m instanceof T.MeshPhysicalMaterial && m.sheen) m.diffuseRoughness ||= 1e-8
    hangingMaterial(m)
  }
  const cable = lights.group.getObjectByName('Copper cord')
  if (!isFirMesh(cable)) throw new Error('Missing lamp cord')
  whiteVertices(cable)
  return () => white.dispose()
}
