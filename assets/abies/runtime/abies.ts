import * as T from 'three'
import { buildFir } from './fir.ts'
import { buildGinkgo } from './ginkgo.ts'
import { buildOrnaments } from './ornaments.ts'
import { buildCrate } from './crate.ts'
import { buildLantern } from './lantern.ts'
import { arrangement } from './arrange.ts'
import { settleFir } from './clearance.ts'
import { responses } from './response.ts'

export const defaultSeed = 20261225
export { arrangement } from './arrange.ts'
export { growFir } from './fir-growth.ts'

type Wind = number | T.Vector2 | { x: number; z: number } | readonly number[]
interface TreePose {
  time?: number
  wind?: Wind
  starPower?: number
}

export interface AbiesOptions extends TreePose {
  seed?: number
  quality?: 'balanced' | 'high'
  starLight?: boolean
  castShadow?: boolean
  receiveShadow?: boolean
  translucency?: boolean
  windMotion?: boolean
}

export interface Abies {
  group: T.Group
  parts: Record<'fir' | 'ginkgo' | 'ornaments' | 'crate' | 'star', T.Group>
  metrics: {
    seed: number
    quality: 'balanced' | 'high'
    triangles: number
    meshes: number
    needles: number
    forks: number
    secondaryForks: number
    clusters: number
    fans: number
    ornaments: number
    studs: number
    weaveRows: number
    weaveStakes: number
    braids: number
    facets: number
  }
  state: { time: number; wind: T.Vector2; starPower: number }
  sites: ReturnType<typeof arrangement>
  fit: ReturnType<typeof settleFir>
  clusters: ReturnType<typeof buildGinkgo>['clusters']
  forks: ReturnType<typeof buildFir>['forks']
  secondaryForks: ReturnType<typeof buildFir>['secondaryForks']
  ornaments: ReturnType<typeof buildOrnaments>['ornaments']
  starLight: T.PointLight | null
  starCenter: T.Vector3
  update(seconds?: number, pose?: TreePose): Abies
  dispose(): void
}

function readWind(w: Wind): [number, number] {
  if (typeof w === 'number') return [w, 0]
  if (typeof w !== 'object' || w === null) return [NaN, NaN]
  if ('isVector2' in w) return [w.x, w.y]
  if ('x' in w) return [w.x, w.z]
  return [w[0], w[2]]
}

// No scene, renderer, firelight, environment, or animation loop is created here.
// All generated objects use metres and share an origin at the centre of the floor.
export function createAbies(options: AbiesOptions = {}): Abies {
  const {
    seed = defaultSeed,
    quality = 'high',
    starLight = true,
    starPower = 1,
    castShadow = true,
    receiveShadow = true,
    translucency = true,
    windMotion = true,
  } = options
  if (!Number.isSafeInteger(seed) || !['balanced', 'high'].includes(quality))
    throw new RangeError('Invalid preset')
  if (![options.time ?? 0, starPower, ...readWind(options.wind ?? 0)].every(Number.isFinite))
    throw new RangeError('Invalid clock, wind or lantern intensity')
  const config = { seed, quality }
  const fir = buildFir(config)
  const sites = arrangement(fir.forks, seed, fir.secondaryForks)
  const leaves = buildGinkgo({ ...config, sites: sites.ginkgo })
  const fit = settleFir(fir, leaves)
  const decorations = buildOrnaments({ ...config, sites: sites.ornaments })
  const crate = buildCrate(config)
  const star = buildLantern(config)
  star.group.name = 'Abies · Folded star'
  const group = new T.Group()
  group.name = 'Abies · Golden fans'
  const parts = {
    fir: fir.group,
    ginkgo: leaves.group,
    ornaments: decorations.group,
    crate: crate.group,
    star: star.group,
  }
  group.add(...Object.values(parts))
  const meshes = Object.values(parts)
    .flatMap((g) => g.children)
    .filter(
      (o): o is T.Mesh<T.BufferGeometry, T.Material> => o instanceof T.Mesh && !Array.isArray(o.material),
    )
  let triangles = 0
  for (const mesh of meshes) {
    mesh.castShadow = mesh.castShadow && castShadow
    mesh.receiveShadow = mesh.receiveShadow && receiveShadow
    const geo = mesh.geometry
    triangles +=
      ((geo.index?.count ?? geo.attributes.position.count) / 3) *
      (mesh instanceof T.InstancedMesh ? mesh.count : 1)
  }
  const uniforms = responses(meshes, { windMotion, translucency })
  const metrics = {
    seed,
    quality,
    triangles,
    meshes: meshes.length,
    needles: fir.group.userData.needleCount,
    forks: fir.forks.length,
    secondaryForks: fir.secondaryForks.length,
    clusters: leaves.clusters.length,
    fans: leaves.clusters.reduce((n, f) => n + f.count, 0),
    ornaments: decorations.ornaments.length,
    studs: crate.studs,
    weaveRows: crate.rows,
    weaveStakes: crate.stakes,
    braids: crate.braids,
    facets: star.facets,
  }
  group.userData = { ...metrics, unit: 'metre', up: '+Y', front: '+Z' }
  if (starLight) group.add(star.light)
  const state = { time: 0, wind: new T.Vector2(), starPower: 0 }
  let disposed = false
  // Snapshot ownership before the host assigns its own environment, swaps a
  // material, or adds props. Never dispose a texture supplied by the page.
  const clean = new Set<T.BufferGeometry | T.Material | T.InstancedMesh | T.Texture>()
  for (const m of meshes) {
    clean.add(m.geometry)
    clean.add(m.material)
    if (m instanceof T.InstancedMesh) clean.add(m)
    if (m.customDepthMaterial) clean.add(m.customDepthMaterial)
    if (m.customDistanceMaterial) clean.add(m.customDistanceMaterial)
    for (const t of Object.values(m.material)) if (t instanceof T.Texture) clean.add(t)
  }
  function update(seconds = 0, pose: TreePose = {}) {
    if (disposed) throw new Error('Disposed fir')
    const t = pose.time ?? state.time + Math.min(seconds, 0.1)
    const [x, z] = readWind(pose.wind ?? state.wind)
    const power = pose.starPower ?? state.starPower
    if (!Number.isFinite(seconds) || seconds < 0 || ![t, x, z, power].every(Number.isFinite))
      throw new RangeError('Check seconds, wind and lantern intensity')
    state.time = t
    state.wind.set(x, z).clampLength(0, 2.8)
    state.starPower = T.MathUtils.clamp(power, 0, 2)
    uniforms.time.value = t
    uniforms.wind.value.copy(state.wind)
    star.setPower(state.starPower)
    const sway = windMotion
      ? 0.013 * (0.72 + 0.2 * Math.sin(1.74 * t - 1.23 * 2.19) + 0.12 * Math.sin(3.07 * t + 0.8 * 2.19))
      : 0
    star.light.position.copy(star.center)
    star.light.position.x += sway * state.wind.x
    star.light.position.z += sway * state.wind.y
    star.light.intensity *= parts.star.visible ? 1 : 0
    return api
  }
  function dispose() {
    if (disposed) return
    disposed = true
    group.removeFromParent()
    for (const o of clean) o.dispose()
    star.light.dispose()
    clean.clear()
    group.clear()
  }
  const api: Abies = {
    group,
    parts,
    metrics,
    state,
    update,
    dispose,
    sites,
    fit,
    clusters: leaves.clusters,
    forks: fir.forks,
    secondaryForks: fir.secondaryForks,
    ornaments: decorations.ornaments,
    starLight: starLight ? star.light : null,
    starCenter: star.center,
  }
  return update(0, { time: options.time ?? 0, wind: options.wind ?? 0, starPower })
}
