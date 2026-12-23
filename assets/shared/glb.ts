import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import * as T from 'three'

type Extensions = Record<string, object>
interface Node {
  name: string
  children?: number[]
  extras?: object
  mesh?: number
  matrix?: number[]
  extensions?: Extensions
}
type MapRef = { index: number; texCoord?: number }
export interface Surface {
  name: string
  pbrMetallicRoughness: {
    metallicFactor: number
    roughnessFactor: number
    baseColorFactor?: number[]
    baseColorTexture?: MapRef
    metallicRoughnessTexture?: MapRef
  }
  normalTexture?: MapRef & { scale: number }
  occlusionTexture?: MapRef & { strength: number }
  emissiveTexture?: MapRef
  emissiveFactor?: number[]
  alphaMode?: 'MASK' | 'BLEND'
  alphaCutoff?: number
  doubleSided?: boolean
  extensions?: Extensions
}
interface Primitive {
  attributes: Record<string, number>
  material: number
  indices?: number
}
type Attribute = T.BufferAttribute | T.InterleavedBufferAttribute
type Accessor = {
  bufferView: number
  componentType: number
  count: number
  type: string
  min?: number[]
  max?: number[]
}

// One scene, one binary buffer, indexed PNGs and one material per primitive.
export function model(generator: string, name: string, extras: object) {
  const root: number[] = []
  const nodes: Node[] = [{ name, children: root, extras }]
  const meshes: { name: string; primitives: Primitive[] }[] = []
  const accessors: Accessor[] = [],
    materials: Surface[] = []
  const bufferViews: { buffer: number; byteOffset: number; byteLength: number; target?: number }[] = []
  const images: { name: string; mimeType: string; bufferView: number }[] = []
  const textures: { source: number; sampler: number }[] = [],
    samplers: { wrapS: number; wrapT: number; magFilter: number; minFilter: number }[] = []
  const extensionsUsed = new Set<string>(),
    extensionsRequired = new Set<string>()
  const chunks: Buffer[] = []
  let byteLength = 0

  function data(bytes: Buffer, target?: number) {
    const padding = -bytes.length & 3
    chunks.push(bytes, Buffer.alloc(padding))
    const view = { buffer: 0, byteOffset: byteLength, byteLength: bytes.length, target }
    byteLength += bytes.length + padding
    return bufferViews.push(view) - 1
  }
  function accessor(attr: Attribute, kind: string) {
    if (!(attr instanceof T.BufferAttribute) || attr.normalized) throw Error('Expected packed ' + kind)
    const { array, count, itemSize } = attr
    const type = ['', 'SCALAR', 'VEC2', 'VEC3', 'VEC4'][itemSize]
    const indices = kind === 'indices'
    const componentType =
      array instanceof Float32Array
        ? 5126
        : array instanceof Uint32Array
          ? 5125
          : array instanceof Uint16Array
            ? 5123
            : 0
    const valid = indices
      ? itemSize === 1 && (componentType === 5125 || componentType === 5123)
      : componentType === 5126
    if (!type || !valid) throw Error('Unsupported ' + kind + ' format')
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    const item: Accessor = { bufferView: data(bytes, indices ? 34963 : 34962), componentType, count, type }
    if (kind === 'POSITION' || kind === 'TRANSLATION') {
      const bounds = new T.Box3().setFromBufferAttribute(attr)
      item.min = bounds.min.toArray()
      item.max = bounds.max.toArray()
    }
    return accessors.push(item) - 1
  }
  function image(name: string, bytes: Buffer, wrapS: number, wrapT = wrapS) {
    const source = images.push({ name, mimeType: 'image/png', bufferView: data(bytes) }) - 1
    let sampler = samplers.findIndex((s) => s.wrapS === wrapS && s.wrapT === wrapT)
    if (sampler < 0) sampler = samplers.push({ magFilter: 9729, minFilter: 9987, wrapS, wrapT }) - 1
    return textures.push({ source, sampler }) - 1
  }
  function extension(target: Surface | Node, key: string, properties: object, required = false) {
    extensionsUsed.add(key)
    if (required) extensionsRequired.add(key)
    ;(target.extensions ??= {})[key] = properties
  }
  function group(name: string) {
    const children: number[] = []
    root.push(nodes.push({ name, children }) - 1)
    return children
  }
  function mesh(parent: number[], name: string, primitive: Primitive) {
    const node: Node = { name, mesh: meshes.push({ name, primitives: [primitive] }) - 1 }
    parent.push(nodes.push(node) - 1)
    return node
  }
  async function save(url: URL) {
    const doc = {
      asset: { version: '2.0', generator },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes,
      meshes,
      accessors,
      buffers: [{ byteLength }],
      bufferViews,
      images,
      textures,
      materials,
      extensionsUsed: [...extensionsUsed],
      samplers,
      extensionsRequired: extensionsRequired.size ? [...extensionsRequired] : undefined,
    }
    const raw = Buffer.from(JSON.stringify(doc))
    const json = Buffer.concat([raw, Buffer.alloc(-raw.length & 3, 32)])
    const header = Buffer.alloc(20),
      bin = Buffer.alloc(8)
    header.write('glTF')
    header.writeUInt32LE(2, 4)
    header.writeUInt32LE(28 + json.length + byteLength, 8)
    header.writeUInt32LE(json.length, 12)
    header.write('JSON', 16)
    bin.writeUInt32LE(byteLength, 0)
    bin.write('BIN', 4)
    await mkdir(new URL('.', url), { recursive: true })
    const temp = new URL(url.href + '.' + process.pid + '.tmp')
    try {
      await writeFile(temp, Buffer.concat([header, json, bin, ...chunks]))
      await rename(temp, url)
    } finally {
      await rm(temp, { force: true })
    }
    console.log(url.pathname.split('/').pop(), meshes.length, 'meshes,', images.length, 'textures')
  }
  return { root, group, mesh, accessor, image, materials, extension, save }
}

// DataTexture pixels stay on the source material. Edit a copy for glTF.
export function rgba(map: T.Texture | null) {
  if (!(map instanceof T.DataTexture)) throw Error('Expected DataTexture')
  const { width, height, data } = map.image
  if (!(data instanceof Uint8Array) || data.length !== width * height * 4)
    throw Error('Expected RGBA8 on ' + map.name)
  const png = new PNG({ width, height })
  png.data.set(data)
  return png
}

// Restore an orthogonal basis at degenerate UVs on pinched tips.
export function tangents(geometry: T.BufferGeometry, uv: Attribute, project = false) {
  const g = geometry.clone()
  g.setAttribute('uv', uv)
  g.computeTangents()
  const { normal, tangent } = g.attributes,
    n = new T.Vector3(),
    t = new T.Vector3()
  for (let i = 0; i < tangent.count; i++) {
    n.fromBufferAttribute(normal, i)
    t.fromBufferAttribute(tangent, i)
    if (project) {
      n.normalize()
      t.addScaledVector(n, -t.dot(n))
    }
    if (!(t.lengthSq() > (project ? 1e-10 : 0.0001)))
      t.set(Math.abs(n.x) > 0.85 ? 0 : 1, Math.abs(n.x) > 0.85 ? 1 : 0, 0).cross(n)
    t.normalize()
    tangent.setXYZW(i, t.x, t.y, t.z, tangent.getW(i) < 0 ? -1 : 1)
  }
  g.dispose()
  return tangent
}
