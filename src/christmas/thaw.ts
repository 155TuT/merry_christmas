import * as THREE from 'three'
import { type HeightField, Batch, V, TAU } from '../harbour/geometry.ts'
import { clamp, field, randomSource } from '../field.ts'
import {
  clearingEdge,
  hearthSite,
  hearthRadius,
  snowmanSite,
  woodSite,
  signedFootprint,
  contactOcclusion,
} from './site.ts'

type Face = [origin: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3]
interface Fragment {
  point: THREE.Vector3
  rx: number
  rz: number
  h: number
  c: number
  sn: number
  albedo: number
}
interface Gravel extends Fragment {
  slope: THREE.Vector3
  powder: boolean
  charred: boolean
}
interface SnowClod extends Fragment {
  powder: true
  slope?: never
}

// Sample the actual triangles, including the alternating diagonals and
// the abrupt bank around the cut. These triangles survive every LOD.
function localFaces(terrain: THREE.BufferGeometry, foot: Face[]) {
  const p = terrain.attributes.position,
    f = terrain.index!.array,
    cells: Face[] = []
  for (let i = 0; i < f.length; i += 3) {
    const x = p.getX(f[i]) - hearthSite.x,
      z = p.getZ(f[i]) - hearthSite.z
    const dx = p.getX(f[i]) - snowmanSite.x,
      dz = p.getZ(f[i]) - snowmanSite.z
    if (x * x + z * z > 6.35 && dx * dx + dz * dz > 0.88) continue
    const a = V().fromBufferAttribute(p, f[i])
    const tri: Face = [
      a,
      V()
        .fromBufferAttribute(p, f[i + 1])
        .sub(a),
      V()
        .fromBufferAttribute(p, f[i + 2])
        .sub(a),
    ]
    if (x * x + z * z <= 6.35) cells.push(tri)
    else foot.push(tri)
  }
  return cells
}

const extent = 5.2
// Optical contact on the porous fine substrate. Each particle occludes
// the sky under its footprint and a longer sector opposite the flames.
function shadowMap(pieces: Gravel[]) {
  const n = 384,
    s = n / extent,
    data = new Uint8Array(n * n * 2).fill(255)
  for (const { point, rx, rz, h, c, sn, powder } of pieces) {
    const x = point.x - hearthSite.x,
      z = point.z - hearthSite.z,
      r = Math.hypot(x, z)
    const cx = x * s + n * 0.5,
      cz = z * s + n * 0.5
    const tail = (r * h) / 0.99,
      limit = Math.ceil((tail + rx * 2.35) * s)
    for (let j = Math.max(0, Math.floor(cz - limit)); j < Math.min(n, cz + limit); j++)
      for (let i = Math.max(0, Math.floor(cx - limit)); i < Math.min(n, cx + limit); i++) {
        const dx = (i + 0.5 - cx) / s,
          dz = (j + 0.5 - cz) / s
        const a = (dx * c + dz * sn) / rx,
          b = (dz * c - dx * sn) / rz
        const forward = clamp((dx * x + dz * z) / (r * tail))
        const u = a - (forward * tail * (x * c + z * sn)) / (r * rx),
          v = b - (forward * tail * (z * c - x * sn)) / (r * rz)
        const k = 2 * (i + j * n)
        data[k] *= 1 - (powder ? 0.19 : 0.84) * Math.exp(-0.89 * (a * a + b * b))
        data[k + 1] *=
          1 - (powder ? 0.14 : 0.72) * Math.exp(-1.18 * (u * u + v * v)) * (1 - forward * forward)
      }
  }
  const mask = new THREE.DataTexture(data, n, n, THREE.RGFormat)
  mask.name = 'Hearth gravel · sky and fire occlusion'
  mask.magFilter = THREE.LinearFilter
  mask.minFilter = THREE.LinearMipmapLinearFilter
  mask.generateMipmaps = true
  mask.needsUpdate = true
  return mask
}

// Chipped facets at the foot, a softer shoulder and a broken top face.
// Each ring is tied to the slope beneath it so no edge hangs in the air.
function chip(batch: Batch, part: Gravel | SnowClod, rng: () => number, height: HeightField) {
  const { point, rx, rz, h, c, sn, slope, albedo, powder } = part
  const count = 5 + Math.floor(4 * rng())
  const rings: number[][] = [[], [], []],
    angle = rng() * TAU
  const vertex = (x: number, y: number, z: number, ao: number) => {
    const px = point.x + x,
      pz = point.z + z
    const base = powder ? height(px, pz) : point.y + x * slope.x + z * slope.z
    return batch.vertex(V(px, base + y, pz), albedo, 0, x, z, ao)
  }
  for (let i = 0; i < count; i++) {
    const t = ((i + (rng() - 0.5) * 0.38) * TAU) / count + angle
    const sx = rx * (0.76 + 0.28 * rng()) * Math.cos(t),
      sz = rz * (0.78 + 0.3 * rng()) * Math.sin(t)
    const x = sx * c - sz * sn,
      z = sx * sn + sz * c
    const cut = 0.34 + 0.45 * rng()
    rings[0].push(vertex(x * 0.8, -h * 1.27 - 0.012, z * 0.8, 0.24))
    rings[1].push(vertex(x, h * (0.05 + 0.36 * rng()), z, 0.49 + 0.3 * rng()))
    rings[2].push(vertex(x * cut, h * (0.63 + 0.31 * rng()), z * cut, 0.75 + 0.25 * rng()))
  }
  const peak = vertex(0, h, 0, powder ? 1.07 : 0.97)
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count
    for (let k = 0; k < 2; k++) {
      const a = rings[k],
        b = rings[k + 1]
      batch.indices.push(a[i], b[i], a[j], a[j], b[i], b[j])
    }
    batch.indices.push(rings[2][i], peak, rings[2][j])
  }
}

// Snow displaced by setting the largest roll into the bank. Several
// asymmetric hand-packed ridges bind the foot into the original mesh.
// Keep the inner edge below the roll and the outer edge below the snow.
function packedFoot(rim: Batch, height: HeightField) {
  const rng = randomSource(14373),
    lumps = field(964)
  const { x, z } = snowmanSite
  rim.grid(14, 136, (u, v) => {
    const a = TAU * v,
      dx = Math.sin(a),
      dz = Math.cos(a)
    const apron = 0.201 + 0.052 * lumps(dx * 9, dz * 9) + 0.038 * Math.cos(5 * a + 0.7)
    const r = 0.198 + u * (apron + 0.112)
    const px = x + r * dx,
      pz = z + r * dz
    const force =
      0.064 + 0.024 * lumps(8 * dx, 8 * dz) + 0.021 * Math.sin(a * 4 - 1.4) + 0.018 * lumps(29 * px, 29 * pz)
    const settled = 0.74 + 0.26 * Math.cos(a * 3 - 0.1)
    const y =
      height(px, pz) + force * settled * clamp(8 * (1 - u)) * Math.exp(-((r - 0.345) ** 2) / 0.004) - 0.012
    rim.vertex(V(px, y, pz), 0xd5dfe8, 0, u, v, 0.86)
  })
  // Small clods left when the snow was pushed up against the sides.
  for (let k = 0; k < 83; k++) {
    const a = TAU * rng(),
      r = 0.37 + 0.261 * rng() ** 2
    const px = x + r * Math.sin(a),
      pz = z + r * Math.cos(a),
      rx = 0.013 + 0.047 * rng() ** 2
    const point = V(px, height(px, pz), pz)
    chip(
      rim,
      {
        point,
        rx,
        rz: rx * (0.55 + 0.62 * rng()),
        h: rx * (0.22 + 0.52 * rng()),
        c: Math.cos(a),
        sn: Math.sin(a),
        albedo: 0xd0dae5,
        powder: true,
      },
      rng,
      height,
    )
  }
}

function looseSnow(batch: Batch, material: THREE.Material) {
  const mesh = batch.mesh('Crumbling cut and packed snow at the snowman', material)
  const g = mesh.geometry,
    { normal } = g.attributes
  for (const [key, values] of Object.entries({
    climate: [6, 0],
    horizon: [0, 0, 0],
    cover: [0.96, 0.61],
    festivalLight: [0, 0, 0],
  })) {
    const a = new Float32Array(normal.count * values.length)
    for (let i = 0; i < normal.count; i++) a.set(values, i * values.length)
    g.setAttribute(key, new THREE.BufferAttribute(a, values.length))
  }
  // The small, partly melted clumps soften diffusely into the bank.
  for (let i = 0; i < normal.count; i++) {
    const p = g.attributes.position
    g.attributes.cover.setX(i, contactOcclusion(p.getX(i), p.getZ(i)))
    const n = V().fromBufferAttribute(normal, i)
    n.y = Math.max(0.42, n.y) + 0.61
    n.normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
  return mesh
}

export function makeThaw(terrain: THREE.BufferGeometry, material: THREE.Material) {
  const foot: Face[] = [],
    rng = randomSource(721683),
    faces = localFaces(terrain, foot),
    pieces: Gravel[] = [],
    batch = new Batch(),
    rim = new Batch()
  // A clump can straddle two faces with very different slopes. Project
  // its entire footprint, not just the centre, onto the underlying cut.
  const bins = new Map<number, Face[]>(),
    key: HeightField = (x, z) => 64 * Math.floor(x * 5) + Math.floor(z * 5)
  for (const face of [...faces, ...foot]) {
    const [p] = face,
      k = key(p.x, p.z)
    const cell = bins.get(k)
    if (cell) cell.push(face)
    else bins.set(k, [face])
  }
  const height: HeightField = (x, z) => {
    const cell = key(x, z)
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const nearby = bins.get(cell + i * 64 + j)
        if (!nearby) continue
        for (const [a, u, v] of nearby) {
          const dx = x - a.x,
            dz = z - a.z,
            det = u.x * v.z - v.x * u.z
          const b = (dx * v.z - dz * v.x) / det,
            c = (dz * u.x - dx * u.z) / det
          if (b >= -1e-6 && c >= -1e-6 && b + c <= 1.000001) return a.y + b * u.y + c * v.y
        }
      }
    throw Error('Loose snow beyond the edge of the clearing')
  }
  const pick = <T>(values: T[]) => values[Math.floor(rng() * values.length)]
  const slate = [0x555651, 0x555449, 0x806c54, 0x595557, 0x807e78, 0x857666, 0x474540, 0x423f38]
  const snow = [0xbbcbd6, 0x9aafbd, 0xa7bcca, 0xdce3e2, 0xd0dce6]
  const cinder = [0x2a2726, 0x362d28, 0x151414, 0x493324, 0x49423a]
  for (let k = 0; k < 3600 && pieces.length < 365; k++) {
    const [a, v, w] = pick(faces)
    let u = rng(),
      b = rng()
    if (u + b > 1) {
      u = 1 - u
      b = 1 - b
    }
    const p = a.clone().addScaledVector(v, u).addScaledVector(w, b)
    const r = Math.hypot(p.x - hearthSite.x, p.z - hearthSite.z),
      edge = clearingEdge(p.x, p.z)
    if (r < hearthRadius + 0.052 || edge > 0.25 || signedFootprint(p.x, p.z, woodSite) < 0.102) continue
    const powder = edge > -0.042 || (edge > -0.25 && rng() > 0.78)
    if (powder && rng() < 0.37) continue
    const charred = !powder && (r < hearthRadius + 0.231 || rng() < 0.19)
    const albedo = pick(powder ? snow : charred ? cinder : slate)
    const rx = (powder ? 0.022 : 0.011) + (powder ? 0.079 : charred ? 0.064 : 0.062) * rng() ** 2.8
    const rz = rx * ((charred ? 0.13 : 0.45) + (charred ? 0.37 : 0.55) * rng())
    if (
      r - rx < hearthRadius + 0.022 ||
      pieces.some((q) => q.point.distanceToSquared(p) < (0.76 * (q.rx + rx)) ** 2)
    )
      continue
    const h = rz * (0.36 + 0.61 * rng()) * (powder ? 0.48 : 1)
    const theta = rng() * TAU
    const n = V().crossVectors(v, w).normalize()
    const slope = V(-n.x / n.y, 0, -n.z / n.y)
    const item = {
      point: p,
      rx,
      rz,
      h,
      c: Math.cos(theta),
      sn: Math.sin(theta),
      slope,
      albedo,
      powder,
      charred,
    }
    pieces.push(item)
    chip(powder ? rim : batch, item, rng, height)
  }
  packedFoot(rim, height)
  const shingle = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.53 })
  const mesh = batch.mesh('Char and damp shingle', shingle)
  mesh.add(looseSnow(rim, material))
  return { mesh: Object.assign(mesh, { userData: { pieces } }), mask: shadowMap(pieces), extent }
}
