import { Group, Mesh, Vector3, type MeshPhysicalMaterial, type BufferGeometry } from 'three'
import { createDrape, type Drape, type DrapeOptions, type DrapePose } from './drape.ts'
import { createFringe } from './fringe.ts'
import { createNap } from './nap.ts'
import { loadWool, woolMaterials, lightLooseFibers, type WoolMaps, type WoolOptions } from './wool.ts'

export { createDrape, DEFAULT_NECK_Y, NECK_RADIUS } from './drape.ts'
export { loadWool, textureFiles } from './wool.ts'
export { bindNecks } from './attachment.ts'
export interface ScarfOptions extends DrapeOptions, WoolOptions {
  quality?: 'high' | 'balanced'
  fibers?: boolean
  castShadow?: boolean
  receiveShadow?: boolean
}
type WoolMesh = Mesh<BufferGeometry, MeshPhysicalMaterial>
export interface Scarf {
  group: Group
  meshes: Record<'front' | 'back' | 'edge' | 'knots' | 'fringe', WoolMesh> & { fibers?: WoolMesh }
  materials: ReturnType<typeof woolMaterials>
  metrics: Drape['metrics']
  sample: Drape['sample']
  update(seconds: number, pose?: DrapePose): Scarf
  dispose(): void
}

export const dimensions = Object.freeze({
  length: 2.8,
  width: 0.18,
  thickness: 0.003,
  fringe: 0.07,
  groupsPerEnd: 15,
})

/** Construct a ready-to-render scarf, including ownership of its six image maps. */
export async function createScarf(options: ScarfOptions = {}) {
  const textures = await loadWool(options)
  try {
    return assembleScarf(textures, options, true)
  } catch (e) {
    for (const texture of Object.values(textures)) texture.dispose()
    throw e
  }
}

/** Dependency-injected form for preloading and sharing a texture set.
 * By default callers of this function retain ownership of their textures.
 * All points and velocities are relative to group, in m and m/s, Y up.
 */
export function assembleScarf(textures: WoolMaps, options: ScarfOptions = {}, ownsTextures = false): Scarf {
  const fine = options.quality !== 'balanced'
  const drape = createDrape({
    segmentsU: fine ? 40 : 28,
    segmentsV: fine ? 280 : 224,
    edgeSegments: fine ? 4 : 3,
    ...options,
  })
  const group = new Group()
  group.name = 'Caramel · Winter Scarf'
  group.userData.dimensions = { ...dimensions, thickness: drape.thickness }
  const mats = woolMaterials(textures, options)
  const fringe = createFringe(drape, fine, options.colors)
  const fuzz = options.fibers === false ? null : createNap(drape, mats.front.map, fine, fringe.ply)
  if (fuzz && options.grazingLight !== false) lightLooseFibers(fuzz.material)
  const wind = new Vector3()
  function attach(id: string, geometry: BufferGeometry, material: MeshPhysicalMaterial, cast = true) {
    const mesh = new Mesh(geometry, material)
    mesh.name = 'scarf-' + id
    mesh.castShadow = cast && (options.castShadow ?? true)
    mesh.receiveShadow = options.receiveShadow ?? true
    group.add(mesh)
    return mesh
  }
  const meshes = {
    front: attach('front', drape.front, mats.front),
    back: attach('back', drape.back, mats.back),
    edge: attach('edge', drape.edge, mats.edge),
    knots: attach('knots', fringe.knot, mats.fringe),
    fringe: attach('fringe', fringe.ply, mats.fringe),
    ...(fuzz ? { fibers: attach('fibers', fuzz.geometry, fuzz.material, false) } : {}),
  }

  // Keep ownership stable if the host replaces a material or a texture.
  const ownedMaterials = new Set(Object.values(mats))
  if (fuzz) ownedMaterials.add(fuzz.material)
  const ownedMaps = new Set(ownsTextures ? Object.values(textures) : [])
  ownedMaps.add(mats.fringe.normalMap)
  let disposed = false
  function trim(dt: number, pose: DrapePose, reset: boolean) {
    if (pose.wind != null) {
      if ('x' in pose.wind) wind.copy(pose.wind)
      else wind.fromArray(pose.wind)
    }
    fringe.update(dt, wind, drape.metrics.flat, reset, pose)
    if (fuzz && meshes.fibers?.visible) fuzz.update()
  }
  function update(seconds: number, pose: DrapePose = {}) {
    if (disposed) throw new Error('Disposed scarf')
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Expected nonnegative seconds')
    const dt = Math.min(seconds, 0.1)
    const oldFlat = drape.metrics.flat
    drape.update(dt, pose)
    trim(dt, pose, oldFlat !== drape.metrics.flat)
    return api
  }
  function dispose() {
    if (disposed) return
    disposed = true
    group.removeFromParent()
    for (const mesh of Object.values(meshes)) group.remove(mesh)
    drape.dispose()
    fringe.knot.dispose()
    fringe.ply.dispose()
    fuzz?.geometry.dispose()
    for (const mat of ownedMaterials) mat.dispose()
    for (const t of ownedMaps) t.dispose()
    ownedMaterials.clear()
    ownedMaps.clear()
  }
  const api: Scarf = {
    group,
    meshes,
    materials: mats,
    metrics: drape.metrics,
    update,
    sample: drape.sample,
    dispose,
  }
  trim(0, options, true)
  return api
}
