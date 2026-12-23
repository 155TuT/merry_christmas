// Rest pose with reusable needle shoots. --portable expands the instances
// for readers without EXT_mesh_gpu_instancing.
import * as T from 'three'
import { model, tangents } from '../../shared/glb.ts'
import { surfaces } from '../../shared/surface.ts'
import { createAbies } from '../runtime/abies.ts'

const balanced = process.argv.includes('--balanced')
const portable = process.argv.includes('--portable')
const filename = 'abies' + (balanced ? '-balanced' : '') + (portable ? '-portable' : '') + '.glb'
const tree = createAbies({ quality: balanced ? 'balanced' : 'high', starLight: false, wind: 0, starPower: 1 })
const doc = model('Abies · tools/export.ts', tree.group.name, {
  ...tree.group.userData,
  starCenter: tree.starCenter.toArray(),
  note: 'Still tree only. For light, wind and thin leaf response use runtime/abies.ts.',
})
const material = surfaces(doc, 'tree')
const { accessor } = doc

function instanceAttributes(mesh: T.InstancedMesh) {
  if (!mesh.instanceColor) throw Error('Missing needle colours on ' + mesh.name)
  const matrix = new T.Matrix4(),
    v = new T.Vector3(),
    q = new T.Quaternion(),
    scale = new T.Vector3()
  const n = mesh.count,
    pos = new Float32Array(n * 3),
    rot = new Float32Array(n * 4),
    scl = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    mesh.getMatrixAt(i, matrix)
    matrix.decompose(v, q, scale)
    v.toArray(pos, i * 3)
    q.normalize().toArray(rot, i * 4)
    scale.toArray(scl, i * 3)
  }
  return {
    TRANSLATION: accessor(new T.BufferAttribute(pos, 3), 'TRANSLATION'),
    ROTATION: accessor(new T.BufferAttribute(rot, 4), 'ROTATION'),
    SCALE: accessor(new T.BufferAttribute(scl, 3), 'SCALE'),
    _COLOR_0: accessor(mesh.instanceColor, '_COLOR_0'),
  }
}

function expand(mesh: T.InstancedMesh) {
  const {
    index: src,
    attributes: { position, normal, color, uv },
  } = mesh.geometry
  if (!src || !mesh.instanceColor) throw Error('Missing indexed shoot or needle colours on ' + mesh.name)
  const n = position.count,
    total = n * mesh.count
  const dst = new T.BufferGeometry()
  const index = new Uint32Array(mesh.count * src.count)
  const xyz = new Float32Array(total * 3),
    normals = new Float32Array(total * 3)
  const rgb = new Float32Array(total * 3),
    st = new Float32Array(total * 2)
  const matrix = new T.Matrix4(),
    nmat = new T.Matrix3(),
    v = new T.Vector3(),
    tint = new T.Color()
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix)
    mesh.getColorAt(i, tint)
    nmat.getNormalMatrix(matrix)
    for (let k = 0; k < n; k++) {
      const a = (n * i + k) * 3
      v.fromBufferAttribute(position, k).applyMatrix4(matrix).toArray(xyz, a)
      v.fromBufferAttribute(normal, k).applyNormalMatrix(nmat).toArray(normals, a)
      rgb[a] = color.getX(k) * tint.r
      rgb[a + 1] = color.getY(k) * tint.g
      rgb[a + 2] = color.getZ(k) * tint.b
    }
    st.set(uv.array, i * n * 2)
    for (let j = 0; j < src.count; j++) index[i * src.count + j] = src.array[j] + i * n
  }
  dst.setIndex(new T.BufferAttribute(index, 1))
  dst.setAttribute('position', new T.BufferAttribute(xyz, 3))
  dst.setAttribute('normal', new T.BufferAttribute(normals, 3))
  dst.setAttribute('color', new T.BufferAttribute(rgb, 3))
  dst.setAttribute('uv', new T.BufferAttribute(st, 2))
  return dst
}

try {
  for (const group of Object.values(tree.parts)) {
    const assembly = doc.group(group.name)
    for (const m of group.children) {
      if (!(m instanceof T.Mesh)) continue
      if (!(m.material instanceof T.MeshStandardMaterial)) throw Error('Expected PBR material on ' + m.name)
      const g: T.BufferGeometry = m instanceof T.InstancedMesh && portable ? expand(m) : m.geometry
      const { position, normal, color, uv } = g.attributes
      const attributes: Record<string, number> = {
        POSITION: accessor(position, 'POSITION'),
        NORMAL: accessor(normal, 'NORMAL'),
      }
      if (m.material.map || m.material.normalMap || m.material.roughnessMap) {
        attributes.TEXCOORD_0 = accessor(uv, 'TEXCOORD_0')
        if (m.material.normalMap) attributes.TANGENT = accessor(tangents(g, uv), 'TANGENT')
      }
      if (color) {
        // glTF COLOR_0 is bounded. The live tree uses a few values over 1.
        const c = color.clone()
        for (let i = 0; i < c.array.length; i++) c.array[i] = T.MathUtils.clamp(c.array[i], 0, 1)
        attributes.COLOR_0 = accessor(c, 'COLOR_0')
      }
      const node = doc.mesh(assembly, m.name, {
        attributes,
        material: material(m.material),
        indices: g.index ? accessor(g.index, 'indices') : undefined,
      })
      if (m instanceof T.InstancedMesh && !portable)
        doc.extension(node, 'EXT_mesh_gpu_instancing', { attributes: instanceAttributes(m) }, true)
    }
  }
} finally {
  tree.dispose()
}
await doc.save(new URL('../models/' + filename, import.meta.url))
