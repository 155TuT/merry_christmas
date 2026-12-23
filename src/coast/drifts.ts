import * as THREE from 'three'
import { field, clamp, mix, smooth, spline } from '../field.ts'
import { pontoonDistance } from '../harbour/layout.ts'
import { bakeExposure } from './visibility.ts'
import { swell } from '../sea/waves.ts'
import {
  prepareSnow,
  contactOcclusion,
  clearingEdge,
  firSite,
  stacks,
  woodSite,
  snowmanSite,
} from '../christmas/site.ts'

const noise = field(32091)
const edge = spline([
  [-166, -57],
  [-91, -69],
  [-62, -74],
  [-54, -70],
  [-49, -65],
  [-40, -61],
  [-35, -54],
  [-28, -53],
  [-21, -46],
  [-14, -43],
  [-8, -38],
  [-5, -36.2],
  [-3.95, -34.2],
  [-3.2, -31.8],
  [-2.2, -30.1],
  [-0.5, -30.9],
  [1.1, -30.3],
  [1.98, -31.0],
  [3.45, -28.4],
  [4.2, -26.8],
  [6.7, -25.8],
  [8.3, -26.3],
  [10.3, -24.7],
  [11.9, -22.4],
  [12.9, -22.2],
  [14.8, -24.4],
  [17.4, -24.17],
  [22.0, -28.5],
  [26, -28.8],
  [34, -32],
  [43, -28],
  [64, -38],
  [115, -34],
])
const driftLine = spline([
  [-75, -27],
  [-22, -19.4],
  [-14.5, -15.8],
  [-8.3, -14.36],
  [-4.2, -15.1],
  [-0.5, -16.78],
  [3.2, -15.65],
  [6.3, -15.21],
  [10.8, -13.82],
  [19, -15.6],
  [53, -19],
])
const gauss = (x: number) => Math.exp(-x * x)
const C = Math.cos((17 * Math.PI) / 180),
  S = Math.sin((17 * Math.PI) / 180)

export function shoreZ(x: number) {
  return edge(x) + 0.39 * noise(x * 0.86, 7.3) + 0.19 * noise(x * 1.74, 4.6) + 0.068 * noise(x * 6, 31)
}

// Distances along and out from the long wall. The same wall is used to
// shape the snow apron, retain a sill below the door, and shade the bank.
export function cabinDistance(x: number, z: number) {
  const dx = x + 10.745,
    dz = z + 21.89
  const u = Math.abs(dx * C + dz * S) - 3.3,
    v = Math.abs(dx * S - dz * C - 6) - 6
  return Math.hypot(Math.max(0, u), Math.max(0, v)) + Math.min(0, Math.max(u, v))
}

export function terrainY(x: number, z: number) {
  const s = shoreZ(x)
  const waves = noise(x * 0.41, z * 0.53)
  const d = z - s + 0.28 * waves + 0.105 * noise(x * 2.33, z * 1.9)
  if (d < -6) return Math.max(-13, d * 0.63) - 0.25
  const large = noise(x * 0.134, z * 0.147),
    granular = noise(x * 2.43 + z * 0.3, z * 3.37)
  const east = smooth(1.38, 4.38, x)
  const shelf = 1.77 + 0.15 * large + 0.07 * waves - 0.88 * east
  // A smooth subtidal bed runs under the water. A steeper intertidal step
  // and rounded banks stop the snow at the rock shelf, above mean high tide.
  let y = d < 0 ? 0.66 * d : shelf * (1 - Math.exp(-d * 0.52))
  y += (0.21 * waves + 0.12 * granular + 0.065 * noise(x * 5.71, z * 6.23)) * gauss((d - 0.6) * 0.41)
  if (y < 0.2 && x > 2) {
    // Striated rock ledges fan out below the water on the exposed side.
    // Keep a deeper, sheltered run under the floating jetty and boats.
    const outcrop = smooth(2.2, 5, x) * smooth(-4.9, -1.42, d)
    const hummocks = 0.094 * noise(x * 0.93, z * 1.34) + 0.056 * granular
    const rockBed = -0.14 + 0.04 * d + hummocks + 0.033 * noise(x * 4 - z, z * 3 + x)
    y = mix(y, Math.max(y, rockBed), outcrop)
  }
  y += 0.19 * smooth(1.5, 5.4, d) + east * 0.88 * smooth(4.1, 8.85, d)
  y -= 0.19 * gauss((x - 1.16) * 0.73) * smooth(0.5, 1.5, d) * smooth(-22, -26, z)
  const walls = cabinDistance(x, z)
  const footing = smooth(2.52, -0.15, walls)
  y = mix(y, 1.941 + 0.051 * large + 0.035 * waves, footing)
  const thickness = smooth(0.07, 1.08, y)
  // A leeward wind slab with a soft crest merging into the terrain closer
  // to the camera, and a steeper seaward face. No footprints are modelled.
  const sz = z - driftLine(x) - 0.38 * noise(x * 0.24, 51.3) - 0.08 * noise(x * 0.9, 12.9)
  const crest = smooth(-2.54, 0.28, sz)
  const drift = (1.07 + 0.23 * noise(x * 0.13, z * 0.068) + 0.19 * large) * crest
  y += thickness * drift
  // Sheltered powder piles against the wall and along the track to the dock.
  const apron = gauss((x + 3.53) * 0.3) * gauss((z + 24) * 0.27)
  const berm = gauss((x + 1.13) * 0.34) * gauss((z + 28.25 + 0.27 * x) * 0.74)
  y +=
    thickness *
    (0.2 * berm +
      0.092 * gauss((walls - 0.21) * 2.32) +
      (0.01 + apron * 0.061 + 0.016 * footing) * granular +
      (0.003 + 0.022 * apron) * noise(x * 6.83, z * 6.94) +
      (0.037 + 0.031 * apron) * noise(x * 0.86 + z * 0.12, z * 1.55))
  const door = gauss((x + 4.72) / 1.0) * gauss((z + 28.59) / 1.16)
  y -= door * 0.115
  y += thickness * 0.13 * gauss((z + 18.9) * 1.25) * gauss((x - 4) * 0.26)
  y += 0.12 * thickness * gauss((z + 27.5) * 0.43) * gauss((x + 5) * 0.73)
  y -= 0.16 * thickness * gauss((z + 19.4) * 0.45) * gauss((x + 10) * 0.28)
  // Dredge a narrow pocket below the inshore floats. Make room for the
  // full roll envelope and the coarsest drawing grid, then feather into rock.
  if (z < -28 && x > -1 && x < 12) {
    const cut = 1 - smooth(0.26, 1.2, pontoonDistance(x, z))
    y = mix(y, Math.min(y, -0.83 + 0.05 * large + 0.04 * waves), cut)
  }
  return prepareSnow(x, z, y, granular)
}

function stretched(
  i: number,
  begin: number,
  count: number,
  start: number,
  extent: number,
  before: number,
  after: number,
) {
  const t = clamp((i - begin) / count)
  const d = i - begin
  return (
    start +
    extent * t -
    (d < 0 ? before * (d / begin) ** 2 : 0) +
    (d > count ? after * ((d - count) / begin) ** 2 : 0)
  )
}

export function snowSurface(windowPosition?: THREE.Vector3) {
  // Concentrate samples around the sill, the bank and the foreground.
  const nx = 584,
    nz = 368,
    cols = nx + 1,
    len = cols * (nz + 1)
  const x0 = 64,
    z0 = 36
  const positions = new Float32Array(3 * len),
    index = new Uint32Array(nx * nz * 6)
  const climate = new Float32Array(2 * len)
  const cover = new Float32Array(len * 2)
  let j = 0
  for (let z = 0; z <= nz; z++)
    for (let x = 0; x <= nx; x++) {
      const i = z * cols + x
      const px = stretched(x, x0, nx - 2 * x0, -18, 38, 142, 130)
      const pz = stretched(z, z0, nz - 2 * z0, -36, 27, 66, 29)
      const py = terrainY(px, pz)
      positions[i * 3] = px
      positions[i * 3 + 1] = py
      positions[i * 3 + 2] = pz
      climate[i * 2] = cabinDistance(px, pz)
      cover[2 * i] = contactOcclusion(px, pz)
      cover[2 * i + 1] = clearingEdge(px, pz)
      if (x < nx && z < nz) {
        // Vary diagonal orientation to suppress a regular triangulation in the drifts.
        if ((x + z) % 2 === 0) {
          index[j++] = i
          index[j++] = i + cols
          index[j++] = i + 1
          index[j++] = i + 1
          index[j++] = i + cols
          index[j++] = i + cols + 1
        } else {
          index[j++] = i
          index[j++] = i + cols
          index[j++] = i + cols + 1
          index[j++] = i
          index[j++] = i + cols + 1
          index[j++] = i + 1
        }
      }
    }
  // Multi-radius concavity proxy. Positive in hollows, negative on crests.
  for (let z = 1; z < nz; z++)
    for (let x = 1; x < nx; x++) {
      const i = z * cols + x,
        k = i * 3 + 1
      let curv = 0
      for (const r of [1, 4, 11])
        if (x >= r && z >= r && x <= nx - r && z <= nz - r) {
          const dz = 3 * cols * r,
            dx = 3 * r
          curv +=
            (0.25 * (positions[k - dz] + positions[k + dz] + positions[k - dx] + positions[k + dx]) -
              positions[k]) /
            r
        }
      climate[2 * i + 1] = clamp(curv * 8, -0.6, 1)
    }
  const geo = new THREE.BufferGeometry()
  const fullResolution = new THREE.BufferAttribute(index, 1)
  geo.setIndex(fullResolution)
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('climate', new THREE.BufferAttribute(climate, 2))
  geo.setAttribute('cover', new THREE.BufferAttribute(cover, 2))
  geo.computeVertexNormals()
  bakeExposure(geo, { nx, nz, x0, z0 }, windowPosition)
  // Decimate the drawing mesh only. The original normals and heightfield
  // remain authoritative for shading, vegetation and water depth.
  // Preserve each support and a thin ring of its contact shadow. Use the
  // rotated footprint, including the corners of the outermost slats.
  const pads = [...stacks, woodSite].map(({ x, z, c, s, w, d }) => ({
    x,
    z,
    rx: 0.09 + (Math.abs(c) * w + Math.abs(s) * d) * 0.5,
    rz: 0.09 + (Math.abs(s) * w + Math.abs(c) * d) * 0.5,
  }))
  const rim = 0.45 * firSite.scale
  pads.push({ x: firSite.x, z: firSite.z, rx: rim, rz: rim })
  pads.push({ x: snowmanSite.x, z: snowmanSite.z, rx: 0.695, rz: 0.695 })
  const all = [4, 2].map((step) => {
    // One empty tile around the grid makes neighbour lookups valid on
    // every boundary. Sample the baked ash contour, including its apron.
    const stride = nx / step + 2,
      fine = new Uint8Array(stride * (nz / step + 2))
    const tile = (x: number, z: number) => 1 + Math.floor(x / step) + stride * (1 + Math.floor(z / step))
    // Positions are monotone but not uniformly spaced across the bank.
    for (const q of pads) {
      let left = 0,
        right = nx
      while (left < nx && positions[3 * (left + step)] < q.x - q.rx) left += step
      while (right > 0 && positions[3 * (right - step)] > q.x + q.rx) right -= step
      for (let z = 0; z < nz; z += step) {
        if (positions[3 * z * cols + 2] <= q.z + q.rz && positions[3 * (z + step) * cols + 2] >= q.z - q.rz)
          fine.fill(1, tile(left, z), tile(right, z))
      }
    }
    // A contour vertex on a tile corner belongs to all four tiles.
    for (let i = 0; i < len; i++)
      if (cover[2 * i + 1] < 0.58) {
        const x = i % cols,
          z = (i - x) / cols
        fine[tile(x, z)] = fine[tile(x - 1, z)] = 1
        fine[tile(x, z - 1)] = fine[tile(x - 1, z - 1)] = 1
      }

    // Allocate the final index directly. Each split side adds step-1
    // triangles to the transition fan.
    let faces = 0
    for (let z = 0; z < nz; z += step)
      for (let x = 0; x < nx; x += step) {
        const t = tile(x, z)
        const sides = fine[t - 1] + fine[t + stride] + fine[t + 1] + fine[t - stride]
        faces += fine[t] ? 2 * step * step : sides ? 4 + (step - 1) * sides : 2
      }
    const idx = new Uint32Array(3 * faces)
    let k = 0
    function triangle(a: number, b: number, c: number) {
      idx[k++] = a
      idx[k++] = b
      idx[k++] = c
    }
    function side(center: number, a: number, delta: number, split: number) {
      const jump = split ? 1 : step
      for (let i = 0; i < step; i += jump) triangle(center, a + i * delta, a + (i + jump) * delta)
    }
    for (let z = 0; z < nz; z += step)
      for (let x = 0; x < nx; x += step) {
        const t = tile(x, z),
          a = z * cols + x,
          b = a + step * cols
        if (fine[t]) {
          // Copy the exact alternating diagonals of the dense surface.
          for (let j = 0; j < step; j++) {
            const row = 6 * ((z + j) * nx + x)
            for (let i = row; i < row + 6 * step; i++) idx[k++] = index[i]
          }
        } else if (fine[t - 1] || fine[t + stride] || fine[t + 1] || fine[t - stride]) {
          // Fan only the transition tiles. Fine sides meet every vertex
          // of the dense patch. Coarse sides stay one uninterrupted edge.
          const center = a + ((cols + 1) * step) / 2
          side(center, a, cols, fine[t - 1])
          side(center, b, 1, fine[t + stride])
          side(center, b + step, -cols, fine[t + 1])
          side(center, a + step, -1, fine[t - stride])
        } else {
          triangle(a, b, a + step)
          triangle(b, b + step, a + step)
        }
      }
    return new THREE.BufferAttribute(idx, 1)
  })
  all.push(fullResolution)
  // Even if every wave crests in phase, dry triangles can never enter
  // the refracted image. Keep crossing faces intact at every LOD.
  const highTide = swell.reduce((h, w) => h + Math.abs(w.amplitude), 1e-4)
  const shelf = new THREE.BufferGeometry()
  for (const [key, attribute] of Object.entries(geo.attributes)) shelf.setAttribute(key, attribute)
  const wet = all.map(({ array }) => {
    const idx = new Uint32Array(array.length)
    let n = 0
    for (let i = 0; i < array.length; i += 3) {
      const a = array[i],
        b = array[i + 1],
        c = array[i + 2]
      if (Math.min(positions[3 * a + 1], positions[3 * b + 1], positions[3 * c + 1]) <= highTide) {
        idx[n++] = a
        idx[n++] = b
        idx[n++] = c
      }
    }
    return new THREE.BufferAttribute(idx.slice(0, n), 1)
  })
  shelf.setIndex(wet[2])
  return {
    geometry: geo,
    shelf,
    select(level: number) {
      geo.setIndex(all[level])
      shelf.setIndex(wet[level])
    },
  }
}

// Depth in the small inlet where the bottom can be seen. Encode sqrt(d)
// to keep millimetre precision in the shallows on an 8-bit sampler.
export function seabed() {
  const width = 448,
    height = 320
  const data = new Uint8Array(width * height)
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const d = -terrainY((i + 0.5) * 0.1 - 12, (j + 0.5) * 0.1 - 48)
      data[j * width + i] = Math.round(255 * Math.sqrt(clamp(d / 12)))
    }
  const t = new THREE.DataTexture(data, width, height, THREE.RedFormat)
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.name = 'Inlet depth'
  t.needsUpdate = true
  return t
}
