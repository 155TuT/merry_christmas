import * as T from 'three'

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(x, a))
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export function sequence(key: number) {
  let state = key | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let a = Math.imul(state ^ (state >>> 15), state | 1)
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61)
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296
  }
}

function texture(label: string, n: number, name: string, data: Uint8ClampedArray, srgb = false) {
  const tex = new T.DataTexture(new Uint8Array(data.buffer), n, n, T.RGBAFormat)
  tex.name = label + ' · ' + name
  tex.flipY = false
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.anisotropy = 4
  if (srgb) tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function maps(
  label: string,
  n: number,
  colour: Uint8ClampedArray,
  relief: Float32Array,
  heat: Uint8ClampedArray | null,
) {
  const normal = new Uint8ClampedArray(4 * n * n)
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const x = relief[j * n + ((i + n - 1) % n)] - relief[j * n + ((i + 1) % n)]
      const y = relief[((j + n - 1) % n) * n + i] - relief[((j + 1) % n) * n + i]
      const d = 127.5 / Math.sqrt(x * x + y * y + 4)
      normal[k * 4] = 127.5 + x * d
      normal[k * 4 + 1] = 127.5 + y * d
      normal[k * 4 + 2] = 127.5 + 2 * d
      normal[k * 4 + 3] = 255
    }
  return {
    map: texture(label, n, 'surface', colour, true),
    normalMap: texture(label, n, 'relief', normal),
    emissiveMap: heat ? texture(label, n, 'incandescence', heat, true) : null,
  }
}

// A tiled, warped cellular field. The bands separating the nearest two
// cells are clefts in rock and exposed embers in the broken carbon crust.
export function bedSurface(seed: number, high: boolean, kind: 'stone' | 'charcoal') {
  const rock = kind === 'stone'
  const n = high ? 512 : 256
  const colour = new Uint8ClampedArray(4 * n * n)
  const relief = new Float32Array(n * n)
  const heat = rock ? null : new Uint8ClampedArray(4 * n * n)
  const rng = sequence(seed ^ (rock ? 5159 : 7331))
  const table = Float32Array.from({ length: 65536 }, rng)
  function value(u: number, v: number, size: number) {
    let x = u * size,
      y = v * size
    let i = Math.floor(x),
      j = Math.floor(y)
    x -= i
    y -= j
    const t = x * x * (3 - 2 * x),
      s = y * y * (3 - 2 * y)
    i = (i + size) % size
    j = (j + size) % size
    const a = (i + 1) % size,
      b = (j + 1) % size
    return (
      (1 - s) * (table[i + 256 * j] * (1 - t) + table[a + 256 * j] * t) +
      s * (table[i + 256 * b] * (1 - t) + table[a + 256 * b] * t) -
      0.5
    )
  }
  const cols = rock ? 6 : 14,
    rows = rock ? 5 : 10
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const u = (i + 0.5) / n,
        v = (j + 0.5) / n
      const grain = rng() - 0.5
      const dust = value(u, v, 161),
        fleck = value(u, v, 67)
      const broad = value(u, v, 4),
        patch = value(u, v, 13),
        chip = value(u, v, 28)
      const x = u * cols + 0.63 * broad + 0.31 * patch + 0.17 * chip + 0.068 * fleck + 0.026 * dust
      const y =
        v * rows +
        0.56 * value(v, u, 5) +
        0.42 * value(u, v, 11) +
        0.18 * chip -
        0.074 * fleck +
        0.026 * grain
      let first = Infinity,
        second = Infinity,
        block = 0
      const ix = Math.floor(x),
        iy = Math.floor(y)
      for (let cy = iy - 1; cy <= iy + 1; cy++)
        for (let cx = ix - 1; cx <= ix + 1; cx++) {
          const h = ((cx + cols) % cols) + 256 * ((cy + rows) % rows)
          const d2 = (x - cx - 0.16 - 0.68 * table[h]) ** 2 + (y - cy - 0.16 - 0.68 * table[h + 32]) ** 2
          if (d2 < first) {
            second = first
            first = d2
            block = table[h + 64] - 0.5
          } else if (d2 < second) second = d2
        }
      const gap = Math.sqrt(second) - Math.sqrt(first)
      const m = k * 4
      if (rock) {
        const vein =
          1 -
          smooth(
            0,
            0.18,
            Math.abs(0.53 * patch + 0.43 * broad + 0.14 * chip + 0.39 * fleck + 0.11 * dust - 0.33),
          )
        const split = (1 - smooth(0.002, 0.039, gap)) * smooth(-0.12, 0.19, patch + 0.34 * broad)
        const sand = grain * 0.9 + dust + fleck * 0.62
        const spot = smooth(0.29, 0.56, sand * 0.5 + chip * 0.44)
        const tint =
          130 +
          41 * broad +
          44 * patch +
          37 * chip +
          41 * sand +
          23 * block +
          32 * vein -
          72 * split +
          51 * spot
        colour[m] = tint + 6 * patch
        colour[m + 1] = tint * 0.976 + 3 * chip
        colour[m + 2] = tint * 0.94 - 6 * patch
        relief[k] =
          2.1 * patch +
          chip +
          fleck * 0.49 +
          dust * 0.36 +
          grain * 0.3 -
          1.25 * split +
          0.21 * vein +
          0.31 * spot
      } else if (heat) {
        const thin = 1 - smooth(0.005, 0.086, gap)
        const fracture = (1 - smooth(0.039, 0.38, gap)) * (0.88 + 0.46 * fleck + 0.43 * dust + 0.57 * grain)
        const rind = smooth(0.018, 0.17, gap)
        const powder = smooth(
          -0.08,
          0.39,
          0.7 * broad + 0.8 * patch + 0.45 * chip + 0.35 * fleck + 0.5 * block + 0.22 * dust,
        )
        const shade =
          41 + 15 * block + 41 * chip + 25 * dust + 33 * fleck + 42 * grain + 103 * powder - 25 * thin
        colour[m] = shade
        colour[m + 1] = shade * 0.946 + 3 * powder
        colour[m + 2] = shade * 0.9 + 9 * powder
        relief[k] =
          1.4 * rind -
          0.65 * thin +
          1.4 * block +
          1.25 * chip +
          fleck * 0.78 +
          dust * 0.53 +
          grain * 0.49 +
          0.78 * powder
        const fire = clamp(
          (0.23 +
            0.34 * fracture +
            0.51 * thin -
            0.48 * block -
            0.32 * patch +
            0.69 * broad +
            0.48 * chip +
            0.33 * fleck +
            0.27 * grain) *
            (1 - 0.88 * powder),
        )
        heat[m] = 255 * smooth(0.05, 0.72, fire)
        heat[m + 1] = 18 * fire + 144 * smooth(0.5, 1, fire)
        heat[m + 2] = 37 * smooth(0.77, 1, fire)
        heat[m + 3] = 255
      }
      colour[m + 3] = 255
    }
  return maps(rock ? 'Smoke-stained stone' : 'Carbon crust', n, colour, relief, heat)
}

// Use the charcoal grain at its native scale under the chips. A second UV
// channel drives a larger field of transmitted light, masked where a chunk
// touches the bed. The same contact field shades the diffuse vertex colours.
interface AshContact {
  x: number
  z: number
  s: number
  c: number
  length: number
  depth: number
}

export function ashSurface(
  carbon: ReturnType<typeof bedSurface>,
  geo: T.BufferGeometry,
  contacts: readonly AshContact[],
) {
  const { uv, color } = geo.attributes
  const uv1 = uv.clone()
  geo.setAttribute('uv1', uv1)
  if (!carbon.emissiveMap?.image.data) throw new Error('Ash requires incandescent carbon')
  const { data, width: w } = carbon.emissiveMap.image
  const n = 2 * w
  const occlusion = new Uint8ClampedArray(n * n).fill(255)
  const heat = new Uint8ClampedArray(4 * n * n)
  for (const { x, z, s, c, length, depth } of contacts) {
    const cx = n * (0.5 + x * 1.14) - 0.5,
      cy = n * (0.5 + z * 1.14) - 0.5
    const a = length * 1.14 * n,
      b = depth * 1.14 * n
    const extent = a * 1.5 + 1
    for (let j = Math.max(0, Math.ceil(cy - extent)); j <= cy + extent && j < n; j++) {
      for (let i = Math.max(0, Math.ceil(cx - extent)); i <= cx + extent && i < n; i++) {
        const u = ((i - cx) * c - (j - cy) * s) / a,
          v = ((i - cx) * s + (j - cy) * c) / b
        const weight = smooth(0.45, 2.28, u * u + v * v)
        occlusion[n * j + i] *= 0.16 + 0.84 * weight
      }
    }
  }
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i)
    const ao = occlusion[Math.floor(v * n) * n + Math.floor(u * n)] / 255
    const k = 0.07 + 0.49 * ao
    color.setXYZ(i, k * color.getX(i), k * color.getY(i), k * color.getZ(i))
    uv.setXY(i, u * 4, v * 4)
  }
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const d = Math.sqrt(((i + 0.5) / n - 0.5) ** 2 + ((j + 0.5) / n - 0.5) ** 2)
      const sample = 4 * ((j % w) * w + (i % w)),
        mark = 4 * k
      const grain = data[4 * (((j * 7) % w) * w + ((i * 5) % w))] / 255
      const energy = ((1 - smooth(0.307, 0.4, d + 0.028 * grain)) * occlusion[k]) / 255
      heat[mark] = energy * (0.96 * data[sample] + 0.5 * grain * 255)
      heat[mark + 1] = energy * (0.49 * data[sample + 1] + 0.13 * grain * 255)
      heat[mark + 2] = energy * 0.22 * data[sample + 2]
      heat[mark + 3] = 255
    }
  const map = texture('Ash mantle', n, 'incandescence', heat, true)
  map.channel = 1
  return map
}
