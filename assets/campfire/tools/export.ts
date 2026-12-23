// Bake only the fuel bed. The hot gas, smoke and sparks live in the runtime.
import * as T from 'three'
import { model, tangents } from '../../shared/glb.ts'
import { surfaces } from '../../shared/surface.ts'
import { createCampfire } from '../runtime/campfire.ts'

const settings = { quality: 'high', seed: 20261225, time: 1.73, power: 1, wind: 0, lights: false } as const
const meta = {
  ...settings,
  unit: 'm',
  up: '+Y',
  front: '+Z',
  meshes: 0,
  triangles: 0,
  contents: 'Fuel and stone ring. Use runtime/campfire.ts for flame, sparks and light.',
}
const doc = model('campfire/tools/export.ts', 'campfire', meta)
const { accessor } = doc
const material = surfaces(doc, 'fuel')

function append(mesh: T.Mesh, parent: number[]) {
  const { geometry: g, material: m } = mesh
  if (
    mesh instanceof T.InstancedMesh ||
    !(m instanceof T.MeshStandardMaterial) ||
    !g.index ||
    g.drawRange.start !== 0 ||
    g.drawRange.count < g.index.count
  )
    throw Error('Expected one complete indexed mesh per material')
  const a = g.attributes
  const attributes: Record<string, number> = {
    POSITION: accessor(a.position, 'POSITION'),
    NORMAL: accessor(a.normal, 'NORMAL'),
  }
  if (m.vertexColors) {
    if (!a.color.array.every((x) => x >= 0 && x <= 1))
      throw Error('Out-of-range vertex colour on ' + mesh.name)
    attributes.COLOR_0 = accessor(a.color, 'COLOR_0')
  }
  const channels = new Set(
    [m.map, m.normalMap, m.emissiveMap, m.roughnessMap].flatMap((t) => (t ? [t.channel] : [])),
  )
  for (const channel of channels) {
    const semantic = 'TEXCOORD_' + channel
    attributes[semantic] = accessor(a[channel ? 'uv1' : 'uv'], semantic)
  }
  if (m.normalMap) {
    if (m.normalMap.channel !== 0) throw Error('Tangent basis requires UV0')
    attributes.TANGENT = accessor(a.tangent ?? tangents(g, a.uv, true), 'TANGENT')
  }
  const node = doc.mesh(parent, mesh.name || 'fuel-' + meta.meshes, {
    attributes,
    indices: accessor(g.index, 'indices'),
    material: material(m),
  })
  if (!mesh.matrixWorld.equals(new T.Matrix4())) node.matrix = mesh.matrixWorld.toArray()
  meta.meshes++
  meta.triangles += g.index.count / 3
}

const fire = createCampfire(settings)
try {
  fire.update(0, settings)
  fire.group.updateMatrixWorld(true)
  for (const name of ['bed', 'logs'] as const) {
    const parent = doc.group(name)
    fire.parts[name].traverse((o) => {
      if (o instanceof T.Mesh) append(o, parent)
    })
    if (!parent.length) throw Error('Missing ' + name)
  }
} finally {
  fire.dispose()
}
await doc.save(new URL('../models/campfire.glb', import.meta.url))
