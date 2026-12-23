import * as THREE from 'three'
import { sequence } from './fir-growth.ts'

const byte = (x: number) => Math.min(255, Math.max(0, Math.round(x)))
const smooth = (x: number) => x * x * (3 - 2 * x)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const saturate = (x: number) => Math.max(0, Math.min(1, x))
function pixels(name: string, w: number, h: number, data: Uint8Array, repeat = false, linear = false) {
  const map = new THREE.DataTexture(data, w, h)
  map.name = name
  map.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace
  map.generateMipmaps = true
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.anisotropy = 4
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.needsUpdate = true
  return map
}

// Two atlas regions, each depicting one side of a single needle. A cutout
// trims the rounded, notched tip. No blending or inter-leaf sorting.
export function foliageMaterial(fine: boolean) {
  const w = 128,
    h = 128,
    rgba = new Uint8Array(w * h * 4)
  const cuticle = new Uint8Array(w * h * 4)
  const rand = sequence(1989)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const reverse = i >= w / 2
      const u = (((i % (w / 2)) + 0.5) * 4) / w - 1,
        v = (j + 0.5) / h
      const x = Math.abs(u + 0.008 * Math.sin(v * 15)) * (fine ? 1 : 2.31)
      const vein = Math.exp(-x * x * 65)
      const band = Math.exp(-(((x - 0.4) / 0.204) ** 4))
      const edge = Math.min(x, 1) ** 6,
        fleck = rand() - 0.5
      const wax = reverse ? band * (0.63 + 0.15 * fleck + 0.055 * Math.sin(u * 141)) : 0
      const tone =
        (0.64 + 0.38 * Math.sqrt(v)) *
        (1 - 0.102 * vein + 0.165 * edge + 0.041 * fleck + 0.025 * Math.sin(u * 16))
      const k = 4 * (j * w + i)
      rgba[k] = byte(tone * ((reverse ? 78 : 56) + 18 * v + wax * 66))
      rgba[k + 1] = byte(tone * ((reverse ? 110 : 98) + 12 * v + wax * 42))
      rgba[k + 2] = byte(tone * ((reverse ? 89 : 54) + 4 * v + wax * 62))
      const tip = saturate((v - 0.944) / 0.056) + vein * 0.1
      const base = saturate(((fine ? 0.11 : 0.29) - v) / (fine ? 0.11 : 0.1))
      const margin = !fine && v < 0.194 ? -1 : 1 - (x / 0.954) ** 2 - tip * tip - base * base * 0.68
      rgba[k + 3] = byte((margin * 16 + 0.5) * 255)
      // Gloss follows the cuticle in two slender bands either side of the
      // midrib. Stomatal strips on the reverse diffuse the same incident light.
      const film = Math.exp(-(((x - 0.48 - 0.05 * Math.sin(8 * v)) / 0.34) ** 4))
      const rough = reverse ? 0.372 + 0.086 * band : 0.335 - 0.094 * film + 0.022 * vein
      cuticle[k] = cuticle[k + 2] = cuticle[k + 3] = 255
      cuticle[k + 1] = byte((rough + 0.042 * fleck + 0.028 * (1 - v)) * 510)
    }
  const material = new THREE.MeshStandardMaterial({
    name: 'Abies · needle cuticle',
    vertexColors: true,
    map: pixels('abies-needle-atlas', w, h, rgba),
    alphaTest: fine ? 0.45 : 0.145,
    roughness: 0.5,
    metalness: 0,
    side: THREE.FrontSide,
    roughnessMap: pixels('abies-needle-cuticle', w, h, cuticle, false, true),
  })
  return material
}

// Smooth bark on young wood, longer grooves on older tissue and horizontal
// lenticels. Height, diffuse colour and tangent-space normals share one field.
export function woodMaterial(fine: boolean) {
  const n = fine ? 512 : 256,
    rand = sequence(290117)
  const random = new Float32Array(128 * 128).map(() => rand())
  function noise(x: number, y: number, nx: number, ny: number) {
    const a = x * nx,
      b = y * ny
    const i = Math.floor(a),
      j = Math.floor(b)
    const u = smooth(a - i),
      v = smooth(b - j)
    const p = (j & (ny - 1)) * 128,
      q = ((j + 1) & (ny - 1)) * 128
    const l = i & (nx - 1),
      r = (i + 1) & (nx - 1)
    return mix(mix(random[p + l], random[p + r], u), mix(random[q + l], random[q + r], u), v)
  }
  const height = new Float32Array(n * n),
    color = new Uint8Array(n * n * 4),
    normal = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i / n,
        v = j / n
      const x = u + 0.043 * noise(u, v, 8, 4) + 0.016 * noise(u, v, 32, 8)
      const y = v + 0.022 * noise(u, v, 4, 8)
      const ridges = noise(x, y, 32, 8),
        scales = noise(x, y, 64, 16),
        grains = noise(x, y, 128, 64)
      const pores = noise(u, y, 32, 128),
        mottling = noise(u, v, 8, 8)
      const lenticel = Math.max(0, pores - 0.77) * 4
      const groove = Math.max(0, 0.31 - ridges) * 2.5
      const grain = (grains - 0.5) * 0.19 + (rand() - 0.5) * 0.17
      const t =
        0.66 + 0.21 * mottling + 0.13 * scales + 0.1 * ridges + grain + 0.18 * lenticel - 0.44 * groove
      const k = j * n + i
      color[k * 4] = byte(133 * t + 7 * scales)
      color[k * 4 + 1] = byte(118 * t + 8 * mottling)
      color[k * 4 + 2] = byte(103 * t + 8 * pores)
      color[k * 4 + 3] = 255
      height[k] = 0.48 * ridges + 0.28 * scales + grain * 0.48 + 0.12 * lenticel - 0.25 * groove
    }
  // Each raised lenticel has an irregular lip and dark fissure. Preserve its
  // position at either texture resolution, including across the seam.
  const pores = sequence(507)
  for (let p = 0; p < 320; p++) {
    const x0 = n * pores(),
      y0 = n * pores(),
      scale = pores()
    const rx = n * (0.0019 + 0.019 * scale * scale),
      ry = n * (0.0016 + 0.0032 * scale)
    const bend = pores() * 0.92 - 0.44,
      tilt = (pores() - 0.5) * 1.26,
      intensity = 0.21 + pores() * 0.66
    for (let j = -Math.ceil(2 * ry); j <= Math.ceil(2 * ry); j++)
      for (let i = -Math.ceil(rx); i <= Math.ceil(rx); i++) {
        const x = i / rx,
          y = j / ry + tilt * x + bend * x * x
        const d = (1 - x * x) * 1.4 - y * y
        if (d <= 0) continue
        const lip = Math.exp(-7 * (y - 0.34) ** 2),
          slit = Math.exp(-20 * (y + 0.13) ** 2)
        const f = (rand() * 0.65 + 0.59) * intensity * Math.min(1, d * 2)
        const k = (Math.floor(y0 + j) & (n - 1)) * n + (Math.floor(x0 + i) & (n - 1))
        height[k] += f * (lip * 0.31 - slit * 0.18)
        const tone = f * (0.15 + 0.36 * lip - 0.5 * slit)
        color[k * 4] = byte(color[k * 4] + 153 * tone)
        color[k * 4 + 1] = byte(color[k * 4 + 1] + 131 * tone)
        color[k * 4 + 2] = byte(color[k * 4 + 2] + 101 * tone)
      }
  }
  const at = (i: number, j: number) => height[(j & (n - 1)) * n + (i & (n - 1))]
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = 4.1 * (at(i - 1, j) - at(i + 1, j))
      const y = 3.8 * (at(i, j - 1) - at(i, j + 1))
      const s = 127.5 / Math.sqrt(x * x + y * y + 1),
        k = 4 * (j * n + i)
      normal[k] = byte(127.5 + s * x)
      normal[k + 1] = byte(127.5 + s * y)
      normal[k + 2] = byte(127.5 + s)
      normal[k + 3] = 255
    }
  return new THREE.MeshStandardMaterial({
    name: 'Abies · bark and terminal wood',
    vertexColors: true,
    roughness: 0.84,
    metalness: 0,
    map: pixels('abies-bark-color', n, n, color, true),
    normalMap: pixels('abies-bark-normal', n, n, normal, true, true),
  })
}
