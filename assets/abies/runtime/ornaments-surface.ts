import {
  type MeshStandardMaterialParameters,
  type MeshPhysicalMaterialParameters,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
} from 'three'
import { lerp, PI, random, TAU } from './ornaments-geometry.ts'

// Deterministic periodic microstructure. R/G/B in the packed map are
// unoccluded / roughness / non-metal. Metallic content comes from the material.
function texture(bytes: Uint8Array, n: number, name: string) {
  const t = new DataTexture(bytes, n, n)
  t.wrapS = t.wrapT = RepeatWrapping
  t.generateMipmaps = true
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.anisotropy = 4
  t.name = name
  t.needsUpdate = true
  return t
}

// A periodic scalar lattice, used to vary the width and colour of wood fibres
// and to break up specular highlights on hand-cast metal.
function lattice(rng: () => number) {
  const grid = Float32Array.from({ length: 96 * 96 }, () => rng() * 2 - 1)
  const g = (i: number, j: number) => grid[(((j % 96) + 96) % 96) * 96 + (((i % 96) + 96) % 96)]
  return (u: number, v: number, n: number, m = n) => {
    const x = u * n,
      y = v * m,
      i = Math.floor(x),
      j = Math.floor(y)
    const a = x - i,
      b = y - j,
      s = a * a * (3 - 2 * a),
      t = b * b * (3 - 2 * b)
    const get = (k: number, h: number) => g((k + n) % n, (h + m) % m)
    return lerp(lerp(get(i, j), get(i + 1, j), s), lerp(get(i, j + 1), get(i + 1, j + 1), s), t)
  }
}

function dye(tag: string, n: number) {
  const rng = random(21767 + tag.charCodeAt(1) * 139),
    f = lattice(rng)
  const data = new Uint8ClampedArray(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n,
        w = (y + 0.5) / n
      const fleck = rng() - 0.5
      const broad = f(u, w, 6, 5) + 0.55 * f(u, w, 13, 11) + 0.34 * f(u, w, 28, 26)
      let c = 251,
        warm = 0
      if (tag === 'cone') {
        const s = u + 0.035 * f(u, w, 8, 3) + 0.019 * f(u, w, 4, 6) + 0.18 * (u - 0.5) * (1 - w)
        const fibre = f(s, w, 59, 5),
          cracks = f(s, w, 41, 3)
        const split = Math.max(0, cracks - 0.51) ** 1.3
        const knob = Math.hypot((u - 0.49) * 1.5, (w - 0.805) * 1.83)
        const core = Math.exp(-knob * knob * 77)
        const lip = Math.exp(-((knob - 0.145) ** 2) * 260)
        c = 224 + 18 * broad + 26 * fibre - 165 * split - 44 * core + 16 * lip + 22 * fleck
        warm = 5 + 13 * core
      } else if (tag === 'brass') {
        const tarnish = Math.max(0, broad + 0.37 * f(u, w, 64, 42) + 0.24 * fleck - 0.37)
        const lathe = 0.76 * f(u, w, 7, 89) + 0.27 * f(u, w, 22, 71)
        c = 249 + 9 * lathe - 48 * tarnish - 18 * tarnish * tarnish + 11 * fleck
        warm = -9 * tarnish
      } else if (tag === 'velvet') {
        const edge = Math.min(u, 1 - u)
        const seam = Math.exp(-((edge - 0.038) ** 2) * 6600)
        c = 237 + 5 * broad + 24 * fleck - 19 * seam + 5 * f(u, w, 63, 8)
      } else if (tag === 'straw') {
        c = 242 + 18 * f(u, w, 26, 3) + 16 * f(u, w, 49, 5) + 6 * broad + 8 * fleck
        warm = 5
      } else if (tag === 'berry') {
        c = 246 + 8 * broad + 7 * fleck - 40 * (rng() < 0.012 ? 1 : 0)
      }
      data.set([c, c - warm * 0.65, c - warm, 255], 4 * (y * n + x))
    }
  const map = texture(new Uint8Array(data.buffer), n, 'ornaments-' + tag + '-colour')
  map.colorSpace = SRGBColorSpace
  return map
}

function detail(tag: string, n: number) {
  const metal = tag === 'brass',
    pile = tag === 'velvet',
    wax = tag === 'berry'
  const rng = random(metal ? 3127 : pile ? 6473 : wax ? 4168 : 7747)
  const h = new Float32Array(n * n),
    orm = new Uint8Array(4 * n * n),
    normals = new Uint8Array(4 * n * n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (TAU * i) / n,
        y = (TAU * j) / n,
        p = j * n + i
      const irregular =
        0.5 * Math.sin(7 * x + 3 * y + 2 * Math.sin(4 * x + y)) +
        0.3 * Math.cos(17 * x - 9 * y + Math.sin(4 * y)) +
        0.2 * Math.cos(29 * x + 11 * y)
      const strand =
        Math.sin(24 * x + 0.7 * Math.sin(3 * y + x)) + 0.47 * Math.sin(39 * x + Math.sin(y * 4 + 2 * x))
      const pileNoise = (rng() - 0.5) * 2
      const grain = metal
        ? 0.6 * irregular + 0.06 * Math.sin(33 * y + 0.5 * Math.sin(2 * x)) + 0.08 * pileNoise
        : pile
          ? pileNoise * 0.66 + 0.35 * Math.sin(31 * x + 8 * y) + 0.28 * irregular
          : wax
            ? 0.23 * irregular + 0.24 * pileNoise
            : 0.81 * strand + 0.36 * pileNoise + 0.18 * irregular
      h[p] = grain
      const gloss = metal
        ? 0.72 + 0.21 * irregular + 0.055 * pileNoise
        : wax
          ? 0.84 + 0.12 * irregular + 0.025 * pileNoise + 0.043 * Math.sin(3 * x + Math.sin(2 * y))
          : 0.94 + 0.043 * pileNoise
      orm.set([255, Math.floor(255 * Math.min(1, gloss)), 0, 255], p * 4)
    }
  const at = (i: number, j: number) => h[((j + n) % n) * n + ((i + n) % n)]
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = 0.52 * (at(i - 1, j) - at(i + 1, j)),
        y = 0.52 * (at(i, j - 1) - at(i, j + 1))
      const k = 127.5 / Math.hypot(x, y, 1)
      normals.set(
        [Math.round(127.5 + k * x), Math.round(127.5 + k * y), Math.round(127.5 + k), 255],
        4 * (j * n + i),
      )
    }
  const gain = metal ? 0.27 : pile ? 0.25 : wax ? 0.14 : 0.42
  return {
    normalMap: texture(normals, n, 'ornaments-' + tag + '-normal'),
    normalScale: new Vector2(gain, gain),
    roughnessMap: texture(orm, n, 'ornaments-' + tag + '-roughness'),
  }
}

// Rasterise short, tapered and slightly curved seed hairs. The background
// retains the colour of undyed fibre, so lower mip levels have no black edge.
function flossMap() {
  const w = 128,
    h = 256,
    bytes = new Uint8Array(4 * w * h)
  const rand = random(351947)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = y / h
      bytes.set([228 + 27 * u, 204 + 51 * u, 174 + 79 * u, 0], 4 * (y * w + x))
    }
  for (let k = 0; k < 41; k++) {
    const side = 2 * rand() - 1,
      lean = side * (0.28 + 0.19 * rand()),
      bend = 0.24 * side * (rand() - 0.35)
    const base = 0.28 + 0.44 * rand(),
      offset = 0.025 + rand() * 0.19
    const top = 0.982 - 0.18 * side * side - 0.28 * rand(),
      thick = 0.43 + 0.82 * rand()
    const phase = rand() * TAU
    for (let y = Math.ceil(offset * h); y < top * h; y++) {
      const t = (y / h - offset) / (top - offset)
      const cx = w * (base + lean * t + bend * Math.sin(PI * t) + 0.009 * Math.sin(9 * t + phase))
      const radius = thick * (0.9 - 0.68 * t * t)
      for (let x = Math.floor(cx) - 2; x <= Math.ceil(cx) + 2; x++) {
        if (x < 2 || x >= w - 2) continue
        const alpha =
          0.88 * Math.min(1, Math.max(0, radius + 0.5 - Math.abs(x - cx))) * Math.min(1, t * 12, (1 - t) * 16)
        const i = 4 * (y * w + x) + 3
        bytes[i] += Math.round((255 - bytes[i]) * alpha)
      }
    }
  }
  const t = new DataTexture(bytes, w, h)
  t.colorSpace = SRGBColorSpace
  t.generateMipmaps = true
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.name = 'ornaments-floss'
  t.needsUpdate = true
  return t
}

export function surfaces(high: boolean) {
  const materials = new Map<string, MeshStandardMaterial>(),
    details = new Map<string, ReturnType<typeof detail>>()
  function maps(tag: string) {
    if (!details.has(tag)) details.set(tag, detail(tag, high ? 128 : 64))
    return details.get(tag)!
  }
  function material(tag: string) {
    if (materials.has(tag)) return materials.get(tag)!
    const base: MeshStandardMaterialParameters = {
      vertexColors: true,
      side: DoubleSide,
      name: 'abies-ornaments-' + tag,
    }
    if (['berry', 'cone', 'brass', 'velvet', 'straw'].includes(tag)) {
      base.map = dye(tag, high && ['cone', 'brass'].includes(tag) ? 256 : 128)
    }
    const physical = (opts: MeshPhysicalMaterialParameters) => new MeshPhysicalMaterial({ ...base, ...opts })
    const standard = (opts: MeshStandardMaterialParameters) => new MeshStandardMaterial({ ...base, ...opts })
    let m
    switch (tag) {
      case 'brass':
        m = physical({
          metalness: 0.87,
          roughness: 0.43,
          clearcoat: 0.08,
          clearcoatRoughness: 0.39,
          ...maps(tag),
        })
        break
      case 'velvet':
        m = physical({
          sheen: 0.9,
          sheenColor: 0xc17688,
          sheenRoughness: 0.69,
          roughness: 0.96,
          specularIntensity: 0.22,
          diffuseRoughness: 0.76,
          ...maps(tag),
        })
        break
      case 'floss':
        m = physical({
          map: flossMap(),
          alphaTest: 0.22,
          alphaToCoverage: true,
          sheen: 0.44,
          sheenColor: 0xecd5a8,
          sheenRoughness: 0.81,
          roughness: 0.96,
          specularIntensity: 0.17,
        })
        break
      case 'grass':
        m = physical({
          sheen: 0.39,
          sheenColor: 0xf2dab4,
          sheenRoughness: 0.82,
          roughness: 0.93,
          specularIntensity: 0.21,
          diffuseRoughness: 0.8,
        })
        break
      case 'berry':
        // A thin, patchy cuticle over the dark fruit, with a softer reflection
        // from the skin below it. The base pigment remains unchanged.
        m = physical({
          roughness: 0.405,
          clearcoat: 0.17,
          clearcoatRoughness: 0.25,
          specularIntensity: 0.57,
          ...maps(tag),
        })
        break
      case 'straw':
        m = physical({
          roughness: 0.78,
          specularIntensity: 0.31,
          sheen: 0.13,
          sheenColor: 0xf0ca89,
          sheenRoughness: 0.69,
          ...maps('grain'),
        })
        break
      case 'cotton':
        m = physical({
          roughness: 0.98,
          diffuseRoughness: 0.73,
          sheen: 0.32,
          sheenColor: 0xe4cbb4,
          sheenRoughness: 0.82,
          specularIntensity: 0.22,
          ...maps('velvet'),
        })
        break
      case 'cone':
        m = standard({ roughness: 0.93, ...maps('grain') })
        break
      default:
        m = standard({ roughness: 0.97 })
    }
    materials.set(tag, m)
    return m
  }
  return material
}
