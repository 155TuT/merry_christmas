// UV follows the sector. Every vein divides as its strip of tissue widens.
// The atlas is procedural, so the same code also runs in the GLB exporter.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace } from 'three'

export function sequence(seed: number) {
  let word = seed | 0
  return () => {
    word = (word + 0x6d2b79f5) | 0
    let n = Math.imul(word ^ (word >>> 15), word | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

const sat = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (t: number) => t * t * (3 - 2 * t)
const byte = (n: number) => Math.min(255, Math.max(0, Math.round(n)))

function clouds(
  dst: Float32Array,
  w: number,
  h: number,
  cols: number,
  rows: number,
  amount: number,
  rand: () => number,
) {
  const stride = cols + 1
  const cells = Float32Array.from({ length: stride * (rows + 1) }, () => (rand() * 2 - 1) * amount)
  for (let y = 0; y < h; y++) {
    const fy = (y * rows) / h,
      row = Math.floor(fy)
    const iy = smooth(fy - row)
    for (let x = 0; x < w; x++) {
      const fx = (x * cols) / w,
        col = Math.floor(fx)
      const ix = smooth(fx - col)
      const a = row * stride + col,
        b = a + stride
      const lo = cells[a] + ix * (cells[a + 1] - cells[a])
      const hi = cells[b] + ix * (cells[b + 1] - cells[b])
      dst[y * w + x] += lo + iy * (hi - lo)
    }
  }
}

function venation(w: number, h: number, rand: () => number) {
  const dst = new Float32Array(w * h)
  function fork(start: number, y0: number, left: number, right: number, depth: number) {
    const split = left + (0.41 + rand() * 0.18) * (right - left)
    const y1 = depth === 4 ? h : Math.round(h * (0.105 + 0.205 * depth + rand() * 0.146))
    const curve = (rand() - 0.5) * (right - left) * 0.13
    const drift = rand() * Math.PI * 2
    const vigour = (1 - 0.089 * depth) * (0.86 + 0.25 * rand())
    for (let y = y0; y < y1; y++) {
      const t = (y - y0) / (y1 - y0)
      // Straighten at a fork. The two daughters share one endpoint.
      const x =
        (start +
          (split - start) * (t * (1.76 - 0.76 * t)) +
          t * (1 - t) * (curve + 0.007 * Math.sin(t * 6 + drift))) *
        (w - 1)
      const width = Math.max(0.55, ((1.27 - 0.15 * depth) * w) / 372)
      for (let i = Math.max(0, Math.floor(x) - 3); i <= Math.min(w - 1, x + 3); i++) {
        const dx = (x - i) / width
        const line = vigour * Math.exp(-0.92 * dx * dx)
        const k = y * w + i
        dst[k] = Math.max(dst[k], line)
      }
    }
    if (depth < 4) {
      fork(split, y1, left, split, depth + 1)
      fork(split, y1, split, right, depth + 1)
    }
  }
  const roots = 5 + Math.floor(rand() * 3)
  for (let i = 0; i < roots; i++) {
    const u = (i + 0.5) / roots
    fork(0.5 + (u - 0.5) * 0.76, 0, i / roots, (i + 1) / roots, 0)
  }
  return dst
}

function freckles(w: number, h: number, rand: () => number, age: number) {
  const marks = new Float32Array(w * h)
  const count = Math.floor(56 + 90 * age + 45 * rand())
  for (let i = 0; i < count; i++) {
    const u = rand() * w,
      v = h * (1 - 0.86 * rand() ** 2)
    const sy = h * (0.0015 + 0.011 * rand() ** 5)
    const sx = sy * (0.52 + 0.62 * rand()) * Math.min(2, h / v)
    const dark = 0.23 + 0.64 * rand()
    const j0 = Math.max(0, Math.floor(v - 1.85 * sy)),
      j1 = Math.min(h - 1, v + 1.85 * sy)
    const i0 = Math.max(0, Math.floor(u - 1.85 * sx)),
      i1 = Math.min(w - 1, u + 1.85 * sx)
    for (let y = j0; y <= j1; y++)
      for (let x = i0; x <= i1; x++) {
        const d = ((x - u) / sx) ** 2 + ((y - v) / sy) ** 2
        const amount = d < 1 ? dark * (0.8 + 0.22 * rand()) : 0.14 * sat((2.6 - d) / 1.6)
        marks[y * w + x] = Math.max(marks[y * w + x], amount)
      }
  }
  return marks
}

// Each tile has a different maturity, including slightly green and amber leaves.
function paintTile(
  n: number,
  tw: number,
  th: number,
  pad: number,
  stride: number,
  color: Uint8Array,
  normal: Uint8Array,
  roughness: Uint8Array,
) {
  const w = tw - 2 * pad,
    h = th - 2 * pad
  const rand = sequence(3100241 + 5011 * n)
  const age = [0.42, 0.92, 0.27, 0.6, 0.75, 0.12, 0.52, 0.33][n]
  const ribs = venation(w, h, rand)
  const dots = freckles(w, h, rand, age)
  const mottling = new Float32Array(w * h),
    wear = new Float32Array(w * h)
  const relief = new Float32Array(w * h)
  clouds(mottling, w, h, 5, 3, 0.62, rand)
  clouds(mottling, w, h, 13, 8, 0.29, rand)
  clouds(mottling, w, h, 34, 20, 0.15, rand)
  clouds(wear, w, h, 24, 17, 0.44, rand)
  clouds(wear, w, h, 60, 53, 0.27, rand)
  clouds(wear, w, h, 164, 94, 0.2, rand)

  // The cuticle follows the radial folds. A separate sequence leaves the
  // pigment and freckles unchanged. Only the incident light reveals the gloss.
  const furrows = new Float32Array(w * h),
    skin = new Uint8Array(w * h)
  const wax = sequence(78471 + 193 * n)
  clouds(furrows, w, h, 52, 4, 0.61, wax)
  clouds(furrows, w, h, 117, 7, 0.32, wax)
  clouds(furrows, w, h, 181, 11, 0.21, wax)
  const x0 = (n % 4) * tw,
    y0 = (n >> 2) * th
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x
      const p = ((y0 + y + pad) * stride + x0 + x + pad) * 4
      const t = y / (h - 1),
        u = x / (w - 1)
      const broad = mottling[k],
        fine = wear[k],
        grain = rand() - 0.5
      const edge = Math.min(1 - t, (1 - Math.abs(2 * u - 1)) * Math.max(t, 0.16))
      const dryLip = sat(1 - edge * 140 + 0.43 * fine)
      const burnt = sat(0.65 + age * 0.8 + fine * 1.8 + broad - edge * 30)
      const lesion = sat((fine + 0.23 * broad + age * 0.18 - 0.52) * 3.8) * 0.48
      const stain = sat(0.72 * burnt * burnt * (0.36 + age) + dots[k] + lesion)
      const green = sat(0.86 - age * 0.62 - t * 2.06 - broad * 0.38)
      const shine = broad * 13 + fine * 10 + grain * 9 + ribs[k] * 27 + dryLip * 10
      color[p] = byte(242 + shine * 0.64 - green * 107 - stain * 151)
      color[p + 1] = byte(215 - age * 57 + (1 - t) * 11 + shine - green * 39 - stain * 129)
      color[p + 2] = byte(30 + (1 - age) * 12 + shine * 0.76 + green * 2 - stain * 24)
      color[p + 3] = 255
      const fold = furrows[k] * (0.46 + 0.54 * t)
      relief[k] = ribs[k] * 0.78 + grain * 0.075 + fine * 0.16 + fold * 0.68 - dots[k] * 0.41 + 0.19 * dryLip
      // Fresher, continuous tissue gives softer moving reflections. Dry lips,
      // damaged tips and age spots scatter the specular lobe more broadly.
      const r =
        0.342 +
        0.047 * age +
        0.046 * broad +
        0.025 * fine +
        0.017 * green +
        0.028 * fold -
        0.043 * ribs[k] +
        0.112 * stain +
        0.086 * dryLip
      skin[k] = byte((255 * Math.max(0.26, r)) / 0.62)
    }
  // Extend each border into the gutter. Mip filtering across tiles would
  // otherwise put a dark line at the base of the next blade.
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      const i = Math.min(w - 1, Math.max(0, x - pad))
      const j = Math.min(h - 1, Math.max(0, y - pad))
      const k = j * w + i,
        p = ((y0 + y) * stride + x0 + x) * 4
      if (i !== x - pad || j !== y - pad) {
        const q = ((y0 + j + pad) * stride + x0 + i + pad) * 4
        color[p] = color[q]
        color[p + 1] = color[q + 1]
        color[p + 2] = color[q + 2]
        color[p + 3] = 255
      }
      const nx = 0.41 * (relief[i > 0 ? k - 1 : k] - relief[i < w - 1 ? k + 1 : k])
      const ny = 0.35 * (relief[j > 0 ? k - w : k] - relief[j < h - 1 ? k + w : k])
      const len = 127.5 / Math.sqrt(1 + nx * nx + ny * ny)
      normal[p] = byte(127.5 + nx * len)
      normal[p + 1] = byte(127.5 + ny * len)
      normal[p + 2] = byte(127.5 + len)
      normal[p + 3] = 255
      // Half resolution in each direction, linear green channel, glTF compatible.
      if (!(x & 1) && !(y & 1)) {
        const right = Math.min(w - 1, Math.max(0, x + 1 - pad))
        const up = Math.min(h - 1, Math.max(0, y + 1 - pad))
        const q = (y0 + y) * stride + 2 * (x0 + x)
        roughness[q + 1] = byte((skin[k] + skin[j * w + right] + skin[up * w + i] + skin[up * w + right]) / 4)
      }
    }
}

export function ginkgoAtlas(high: boolean) {
  const tw = high ? 384 : 192,
    th = high ? 256 : 128,
    pad = high ? 6 : 3
  const w = tw * 4,
    h = th * 2
  const rgb = new Uint8Array(w * h * 4),
    normal = new Uint8Array(w * h * 4)
  const roughness = new Uint8Array(w * h).fill(255)
  for (let n = 0; n < 8; n++) paintTile(n, tw, th, pad, w, rgb, normal, roughness)

  function map(name: string, pixels: Uint8Array, colorSpace?: string | null, scale = 1) {
    const tex = new DataTexture(pixels, w * scale, h * scale, RGBAFormat)
    tex.name = name
    if (colorSpace) tex.colorSpace = colorSpace
    tex.magFilter = LinearFilter
    tex.minFilter = LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.anisotropy = 4
    tex.needsUpdate = true
    return tex
  }
  return {
    map: map('abies-ginkgo-gold', rgb, SRGBColorSpace),
    normalMap: map('abies-ginkgo-veins', normal),
    roughnessMap: map('abies-ginkgo-cuticle', roughness, null, 0.5),
    insetX: (pad + 0.5) / tw,
    insetY: (pad + 0.5) / th,
  }
}

// A small seamless normal field for the three twisted plies of the cotton.
// No ambient light, baked shadow or emission enters this material.
export function cottonNormal() {
  const w = 48,
    h = 384,
    data = new Uint8Array(w * h * 4)
  const rand = sequence(89344)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h,
        index = (w * y + x) * 4
      const a = 2 * Math.PI * (3 * u - 24 * v + 0.037 * Math.sin(18 * Math.PI * v))
      const row = 0.38 * Math.sin(a) + 0.09 * Math.sin(4 * a + 12 * Math.PI * v)
      const nx = row + 0.17 * (rand() - 0.5),
        ny = -0.6 * row + 0.1 * (rand() - 0.5)
      const scale = 127.5 / Math.sqrt(1 + nx * nx + ny * ny)
      data[index] = byte(127.5 + nx * scale)
      data[index + 1] = byte(127.5 + ny * scale)
      data[index + 2] = byte(127.5 + scale)
      data[index + 3] = 255
    }
  const map = new DataTexture(data, w, h, RGBAFormat)
  map.name = 'abies-ginkgo-spun-cotton'
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}
