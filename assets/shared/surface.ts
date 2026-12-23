import { PNG } from 'pngjs'
import * as T from 'three'
import { rgba, type model, type Surface } from './glb.ts'

type MapRole = 'albedo' | 'normal' | 'roughness' | 'lit'

// Shared PBR conversion for the tree and hearth. Cache each encoded map by
// its role and tangent scale, since several materials may share an atlas.
export function surfaces(doc: ReturnType<typeof model>, source: 'tree' | 'fuel') {
  const fuel = source === 'fuel'
  const materials = new Map<T.MeshStandardMaterial, number>()
  const images = new Map<string, number>()

  function texture(map: T.Texture, role: MapRole, label: string, x = 1, y = 1) {
    const key = [map.uuid, role, x, y].join('/')
    const texCoord = map.channel || undefined
    const prior = images.get(key)
    if (prior !== undefined) return { index: prior, texCoord }
    if (
      map.flipY ||
      map.rotation ||
      map.offset.lengthSq() ||
      map.repeat.x !== 1 ||
      map.repeat.y !== 1 ||
      ![0, 1].includes(map.channel)
    )
      throw Error('Unexpected UV transform on ' + map.name)
    if (
      map.magFilter !== T.LinearFilter ||
      map.minFilter !== T.LinearMipmapLinearFilter ||
      map.wrapS !== map.wrapT ||
      (map.wrapS !== T.RepeatWrapping && map.wrapS !== T.ClampToEdgeWrapping)
    )
      throw Error('Unsupported sampler on ' + map.name)
    const rgb = role === 'albedo' || role === 'lit'
    if (map.colorSpace !== (rgb ? T.SRGBColorSpace : T.NoColorSpace))
      throw Error('Wrong colour space on ' + map.name)
    const png = rgba(map),
      pixels = png.data
    // glTF has a single tangent-space normal strength. Fold any anisotropy
    // into the image. B = 1 leaves the scalar metalness unchanged.
    if (role === 'normal')
      for (const [c, ratio] of [x, y].entries()) {
        if (ratio !== 1)
          for (let i = c; i < pixels.length; i += 4)
            pixels[i] = Math.round(127.5 + (pixels[i] - 127.5) * ratio)
      }
    if (role === 'roughness') for (let i = 2; i < pixels.length; i += 4) pixels[i] = 255
    let colorType: 2 | 6 = 2
    if (fuel)
      for (let i = 3; i < pixels.length; i += 4)
        if (pixels[i] !== 255) {
          colorType = 6
          break
        }
    const bytes = PNG.sync.write(
      png,
      fuel ? { colorType, deflateStrategy: role === 'normal' ? 3 : 0, deflateLevel: 6 } : undefined,
    )
    const index = doc.image(
      fuel ? map.name || role : label + ' ' + role,
      bytes,
      map.wrapS === T.RepeatWrapping ? 10497 : 33071,
    )
    images.set(key, index)
    return { index, texCoord }
  }

  return (m: T.MeshStandardMaterial) => {
    const prior = materials.get(m)
    if (prior !== undefined) return prior
    if (
      m.side === T.BackSide ||
      m.transparent ||
      m.bumpMap ||
      m.metalnessMap ||
      m.aoMap ||
      m.alphaMap ||
      m.displacementMap
    )
      throw Error('Unsupported material ' + m.name)
    const out: Surface = {
      name: m.name,
      pbrMetallicRoughness: {
        baseColorFactor: [...m.color.toArray(), m.opacity],
        metallicFactor: m.metalness,
        roughnessFactor: m.roughness,
      },
      doubleSided: m.side === T.DoubleSide,
    }
    const pbr = out.pbrMetallicRoughness
    if (m.map) pbr.baseColorTexture = texture(m.map, 'albedo', m.name)
    // Keep the order of the embedded atlases stable across source rebuilds.
    const rough = () => {
      if (m.roughnessMap) pbr.metallicRoughnessTexture = texture(m.roughnessMap, 'roughness', m.name)
    }
    if (fuel) rough()
    if (m.normalMap) {
      const { x, y } = m.normalScale,
        scale = Math.max(Math.abs(x), Math.abs(y)) || 1
      out.normalTexture = { ...texture(m.normalMap, 'normal', m.name, x / scale, y / scale), scale }
    }
    if (!fuel) rough()
    if (m.alphaTest > 0) {
      out.alphaMode = 'MASK'
      out.alphaCutoff = m.alphaTest
    }
    if (m instanceof T.MeshPhysicalMaterial) {
      if (
        m.specularIntensityMap ||
        m.specularColorMap ||
        m.transmission ||
        m.iridescence ||
        m.anisotropy ||
        m.ior !== 1.5
      )
        throw Error('Unsupported optical layer on ' + m.name)
      if (m.sheen > 0)
        doc.extension(out, 'KHR_materials_sheen', {
          sheenColorFactor: m.sheenColor.toArray().map((x) => x * m.sheen),
          sheenRoughnessFactor: m.sheenRoughness,
        })
      if (m.clearcoat > 0)
        doc.extension(out, 'KHR_materials_clearcoat', {
          clearcoatFactor: m.clearcoat,
          clearcoatRoughnessFactor: m.clearcoatRoughness,
        })
      if (m.specularIntensity !== 1 || fuel)
        doc.extension(out, 'KHR_materials_specular', {
          specularFactor: m.specularIntensity,
          specularColorFactor: fuel ? m.specularColor.toArray() : undefined,
        })
    }
    if (fuel || m.emissive.getHex()) {
      const energy = m.emissive.toArray().map((c) => c * m.emissiveIntensity)
      const strength = Math.max(1, ...energy)
      out.emissiveFactor = energy.map((c) => c / strength)
      if (strength > 1) doc.extension(out, 'KHR_materials_emissive_strength', { emissiveStrength: strength })
      if (m.emissiveMap) out.emissiveTexture = texture(m.emissiveMap, 'lit', m.name)
    }
    const index = doc.materials.push(out) - 1
    materials.set(m, index)
    return index
  }
}
