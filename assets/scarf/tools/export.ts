// Two UV sets keep the full-length pattern and 64-course stitch repeat.
import { readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import { BufferAttribute, type MeshPhysicalMaterial } from 'three'
import { model, rgba, tangents, type Surface } from '../../shared/glb.ts'
import { assembleScarf, textureFiles } from '../runtime/scarf.ts'
import chart from '../design/chart.json' with { type: 'json' }

const flat = process.argv.includes('--flat')
const scarf = assembleScarf({}, { flat, colors: chart.colors })
const doc = model('Winter scarf · tools/export.ts', 'Caramel', {
  dimensionsMetres: scarf.group.userData.dimensions,
  pose: flat ? 'flat' : 'pair',
  neckAnchors: flat
    ? []
    : [
        [-0.31, 1.42, 0],
        [0.31, 1.42, 0],
      ],
  chart: [chart.width, chart.height],
  note: 'Static scarf only. For motion use runtime/scarf.ts.',
})
const { accessor } = doc
const tex: Record<string, number> = {}
for (const name of textureFiles) {
  let bytes: Buffer = await readFile(new URL('../textures/' + name, import.meta.url))
  if (name.endsWith('-normal.png')) {
    // Negating UV.y reverses the bitangent. Mirror tangent-space Y too.
    const img = PNG.sync.read(bytes)
    for (let j = 1; j < img.data.length; j += 4) img.data[j] = 255 - img.data[j]
    bytes = PNG.sync.write(img, { colorType: 2 })
  }
  tex[name] = doc.image(name, bytes, 33071, name.endsWith('-color.png') ? 33071 : 10497)
}
const twist = rgba(scarf.materials.fringe.normalMap)
const twistIndex = doc.image('Ply normal', PNG.sync.write(twist, { colorType: 2 }), 10497)
const materials = new Map<MeshPhysicalMaterial, number>()
function makeMaterial(id: string, m: MeshPhysicalMaterial) {
  const prior = materials.get(m)
  if (prior !== undefined) return prior
  const panel = id === 'front' || id === 'back',
    rim = id === 'edge',
    hair = id === 'fibers'
  const side = id === 'back' ? 'back' : 'front'
  const out: Surface = {
    name: m.name,
    pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: m.roughness },
  }
  const pbr = out.pbrMetallicRoughness
  doc.extension(out, 'KHR_materials_sheen', {
    sheenColorFactor: m.sheenColor.toArray().map((v) => v * m.sheen),
    sheenRoughnessFactor: m.sheenRoughness,
  })
  doc.extension(out, 'KHR_materials_specular', { specularFactor: m.specularIntensity })
  if (panel || rim || hair) pbr.baseColorTexture = { index: tex[side + '-color.png'] }
  if (panel || rim)
    out.normalTexture = { index: tex[side + '-normal.png'], scale: m.normalScale.x, texCoord: 1 }
  if (panel) {
    out.occlusionTexture = { index: tex[side + '-orm.png'], strength: m.aoMapIntensity, texCoord: 1 }
    pbr.metallicRoughnessTexture = { index: tex[side + '-orm.png'], texCoord: 1 }
  }
  if (hair) {
    pbr.baseColorFactor = [1, 1, 1, m.opacity]
    out.alphaMode = 'BLEND'
    out.doubleSided = true
  }
  if (id === 'knots' || id === 'fringe') out.normalTexture = { index: twistIndex, scale: m.normalScale.x }
  const index = doc.materials.push(out) - 1
  materials.set(m, index)
  return index
}

try {
  for (const [id, mesh] of Object.entries(scarf.meshes)) {
    const { geometry: g } = mesh,
      attrs = g.attributes
    const material = makeMaterial(id, mesh.material)
    const attributes: Record<string, number> = {
      POSITION: accessor(attrs.position, 'POSITION'),
      NORMAL: accessor(attrs.normal, 'NORMAL'),
    }
    if (attrs.color) attributes.COLOR_0 = accessor(attrs.color, 'COLOR_0')
    const trim = id === 'fringe' || id === 'knots'
    const uv = attrs.uv.clone()
    if (!trim) for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    attributes.TEXCOORD_0 = accessor(uv, 'TEXCOORD_0')
    let normalUV = uv
    if (!trim && id !== 'fibers') {
      normalUV = new BufferAttribute(uv.array.slice(), 2)
      for (let i = 0; i < uv.count; i++) normalUV.setY(i, uv.getY(i) * 14)
      attributes.TEXCOORD_1 = accessor(normalUV, 'TEXCOORD_1')
    }
    if (g.index) attributes.TANGENT = accessor(tangents(g, normalUV), 'TANGENT')
    doc.mesh(doc.root, mesh.name, {
      attributes,
      material,
      indices: g.index ? accessor(g.index, 'indices') : undefined,
    })
  }
} finally {
  scarf.dispose()
}
await doc.save(new URL('../models/' + (flat ? 'caramel-flat.glb' : 'caramel.glb'), import.meta.url))
