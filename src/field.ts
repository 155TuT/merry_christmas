import * as THREE from 'three'

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export function randomSource(seed: number) {
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Seamless seeded value field. Lattice dimensions must be powers of two.
export function field(seed: number, size = 256) {
  const random = randomSource(seed)
  const table = Float32Array.from({ length: size * size }, () => random() * 2 - 1)
  const mask = size - 1
  return function sample(x: number, y: number) {
    const a = Math.floor(x),
      b = Math.floor(y)
    const u = x - a,
      v = y - b,
      sx = u * u * (3 - 2 * u),
      sy = v * v * (3 - 2 * v)
    const lo = (b & mask) * size,
      hi = ((b + 1) & mask) * size
    const left = a & mask,
      right = (a + 1) & mask
    return mix(mix(table[lo + left], table[lo + right], sx), mix(table[hi + left], table[hi + right], sx), sy)
  }
}

export function tile(bytes: Uint8Array, size: number) {
  const t = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = 4
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

// Red through blue are independent, band-limited slope/variation maps. Alpha
// is an uncorrelated grain distribution. All are sampled in metres.
export function surfaceTexture(size = 512) {
  const t = new Uint8Array(size * size * 4),
    r = randomSource(1329)
  const n = field(28456, 64)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x * 64) / size,
        v = (y * 64) / size,
        i = (y * size + x) * 4
      t[i] = 127.5 + 127.5 * n(u, v)
      t[i + 1] = 127.5 + 127.5 * n(u + 17, v + 34)
      t[i + 2] = 127.5 + 127.5 * n(u - 28, v + 9)
      t[i + 3] = 256 * r()
    }
  const map = tile(t, size)
  map.name = 'Ice crystals and stone flecks'
  return map
}

// Non-uniformly spaced knots, with a centred tangent in world space.
export function spline(knots: readonly (readonly number[])[]) {
  const slopes = knots.map((k, i) => {
    const a = knots[Math.max(0, i - 1)],
      b = knots[Math.min(knots.length - 1, i + 1)]
    const before = (k[1] - a[1]) / (k[0] - a[0]),
      after = (b[1] - k[1]) / (b[0] - k[0])
    return before * after > 0 ? (2 * before * after) / (before + after) : 0
  })
  return (x: number) => {
    let i = 0,
      end = knots.length - 1
    while (i < end - 1 && x > knots[i + 1][0]) ++i
    const a = knots[i],
      b = knots[i + 1],
      h = b[0] - a[0],
      t = clamp((x - a[0]) / h)
    return mix(a[1], b[1], t * t * (3 - 2 * t)) + h * t * (1 - t) * ((1 - t) * slopes[i] - t * slopes[i + 1])
  }
}
