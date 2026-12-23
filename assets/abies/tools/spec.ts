// Measure the rest pose and both mesh densities from the assembled tree.
import * as T from 'three'
import { writeFile } from 'node:fs/promises'
import project from '../../../package.json' with { type: 'json' }
import { createAbies } from '../runtime/abies.ts'

const tree = createAbies({ wind: 0 })
const round = (x: number) => Math.round(x * 1e6) / 1e6
function bounds(root: T.Object3D) {
  const b = new T.Box3().setFromObject(root, true)
  const arr = (v: T.Vector3) => v.toArray().map(round)
  return { min: arr(b.min), max: arr(b.max), size: arr(b.getSize(new T.Vector3())) }
}
function count<Item>(items: Item[], select: (item: Item) => string | number | undefined) {
  const c: Record<string, number> = {}
  for (const x of items) {
    const key = select(x)
    if (key !== undefined) c[key] = (c[key] ?? 0) + 1
  }
  return c
}
function profile(sample: ReturnType<typeof createAbies>) {
  const textures = new Set<T.DataTexture>(),
    materials = new Set<T.Material>()
  const parts: Record<string, { triangles: number; meshes: number }> = {}
  let instances = 0
  for (const [name, assembly] of Object.entries(sample.parts)) {
    let triangles = 0
    for (const child of assembly.children) {
      if (!(child instanceof T.Mesh)) continue
      const { material, geometry } = child
      for (const m of [material].flat()) {
        materials.add(m)
        for (const t of Object.values(m)) if (t instanceof T.DataTexture) textures.add(t)
      }
      const n = child instanceof T.InstancedMesh ? child.count : 1
      if (child instanceof T.InstancedMesh) instances += n
      triangles += (n * (geometry.index?.count ?? geometry.attributes.position.count)) / 3
    }
    parts[name] = { triangles, meshes: assembly.children.length }
  }
  const bytes = [...textures].reduce((n, t) => n + (t.image.data?.byteLength ?? 0), 0)
  return {
    ...sample.metrics,
    instances,
    materials: materials.size,
    textures: textures.size,
    textureBytesWithoutMipmaps: bytes,
    parts,
  }
}
function layer(zone: string) {
  const sites = tree.sites.ginkgo.filter((x) => x.layer === zone)
  const scale = sites.map((x) => x.scale)
  return {
    clusters: sites.length,
    leaves: sites.reduce((s, x) => x.count + s, 0),
    sizes: count(sites, (s) => s.count),
    scale: [round(Math.min(...scale)), round(Math.max(...scale))],
  }
}
const layers = Object.fromEntries(['upper', 'middle', 'lower'].map((zone) => [zone, layer(zone)]))
const balanced = createAbies({ quality: 'balanced', wind: 0 })
const data = {
  name: '金扇冷杉',
  id: 'abies',
  revision: 2,
  three: project.dependencies.three,
  runtime: 'runtime/abies.ts',
  static: 'models/abies.glb',
  layout: 'design/arrangement.json',
  coordinates: { unit: 'm', up: '+Y', front: '+Z', origin: 'centre of rattan collar on floor' },
  rest: bounds(tree.group),
  parts: Object.fromEntries(Object.entries(tree.parts).map(([k, g]) => [k, { name: g.name, ...bounds(g) }])),
  motion: { wind: 'local XZ in m/s', speedLimit: 2.8, deltaLimitSeconds: 0.1, recommendedClearance: 0.15 },
  ginkgo: {
    layerSplitY: [0.98, 1.77],
    layers,
    secondOrderBundles: tree.sites.ginkgo.filter((s) => s.id >= 10000).length,
    garland: {
      bands: count(tree.sites.ginkgo, (s) => s.band),
      bottomBand: 0,
      topBand: 3,
      plumes: count(
        tree.sites.ornaments.filter((s) => s.kind === 'grass'),
        (s) => s.band,
      ),
    },
    darkCotton: true,
    siteIdsUnique: true,
  },
  decoration: count(tree.ornaments, (x) => x.kind),
  crate: {
    type: 'woven rattan collar',
    pairedStakes: tree.metrics.weaveStakes,
    pairedRows: tree.metrics.weaveRows,
    braidedRims: tree.metrics.braids,
  },
  star: {
    position: tree.starCenter.toArray(),
    points: 12,
    facets: tree.metrics.facets,
    strawEdges: 90,
    lightColor: '#ffbb61',
    pointIntensity: 0.135,
    defaultPower: 1,
    range: [0, 2],
  },
  profiles: { high: profile(tree), balanced: profile(balanced) },
}
await writeFile(new URL('../design/spec.json', import.meta.url), JSON.stringify(data, null, 2) + '\n')
tree.dispose()
balanced.dispose()
