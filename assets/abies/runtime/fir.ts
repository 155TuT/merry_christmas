import * as THREE from 'three'
import { growFir, sequence, type Strand } from './fir-growth.ts'
import { foliageMaterial, woodMaterial } from './fir-surface.ts'

const V = THREE.Vector3,
  UP = new V(0, 1, 0),
  EAST = new V(1, 0, 0)
const tau = Math.PI * 2
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

function buffer() {
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    color: number[] = [],
    index: number[] = []
  return {
    index,
    add(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, r: number, g: number, b: number) {
      position.push(p.x, p.y, p.z)
      normal.push(n.x, n.y, n.z)
      uv.push(u, v)
      color.push(r, g, b)
      return position.length / 3 - 1
    },
    finish() {
      const geometry = new THREE.BufferGeometry()
      for (const [name, values] of Object.entries({ position, normal, uv, color })) {
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, name === 'uv' ? 2 : 3))
      }
      geometry.setIndex(index)
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      return geometry
    },
  }
}

function barkGeometry(curves: Strand[], fine: boolean) {
  const mesh = buffer(),
    indices = mesh.index
  const sides = fine ? [32, 9, 6, 4] : [18, 6, 4, 3]
  const axis = new V(),
    right = new V(),
    up = new V(),
    n = new V(),
    p = new V()
  for (const { order, points, radii, tint, phase } of curves) {
    const m = sides[order],
      end = points.length - 1
    let offset = phase * 2,
      first = 0,
      baseRing = 0
    for (let j = 0; j <= end; j++) {
      const next = points[Math.min(j + 1, end)],
        prev = points[Math.max(j - 1, 0)]
      axis.subVectors(next, prev).normalize()
      if (!j) right.crossVectors(axis, Math.abs(axis.y) > 0.95 ? EAST : UP).normalize()
      else right.addScaledVector(axis, -right.dot(axis)).normalize()
      up.crossVectors(axis, right).normalize()
      if (j) offset += points[j].distanceTo(prev) / (order === 0 ? 0.324 : 0.164)
      const t = j / end,
        r = radii[j]
      const shade = tint * (order === 0 ? 0.63 : mix(0.32, 0.76, t))
      const warm = order === 0 ? 0.91 : 1.1
      for (let i = 0; i <= m; i++) {
        const a = (i * tau) / m,
          cs = Math.cos(a),
          sn = Math.sin(a)
        n.copy(right).multiplyScalar(cs).addScaledVector(up, sn)
        const relief = order === 0 ? 0.045 * Math.cos(5 * a + 7 * t) + 0.026 * Math.cos(11 * a - 5 * t) : 0
        p.copy(points[j]).addScaledVector(n, r * (1 + relief))
        const u = phase + i / m,
          f = shade * (0.96 + 0.045 * Math.cos(a * 3 + 9 * phase))
        const k = mesh.add(p, n, u, offset, f * warm, f, f * (order === 0 ? 1 : 0.77))
        if (i === 0) first = k
        if (j && i) {
          const a = k - m - 2,
            b = a + 1,
            c = k - 1
          indices.push(a, b, c, b, k, c)
        }
      }
      if (!j) baseRing = first
    }
    // A slightly raised cap at the distal end of each fine twig.
    p.copy(points[end]).addScaledVector(axis, order === 0 ? 0 : radii[end] * 1.5)
    const tip = mesh.add(p, axis, phase + 0.5, offset + 0.01, 1.08, 0.69, 0.42)
    for (let i = 0; i < m; i++) indices.push(first + i, first + i + 1, tip)
    if (!order) {
      const base = mesh.add(
        points[0],
        axis.subVectors(points[0], points[1]).normalize(),
        phase + 0.5,
        phase * 2 - 0.01,
        0.54,
        0.4,
        0.33,
      )
      for (let i = 0; i < m; i++) indices.push(base, baseRing + i + 1, baseRing + i)
    }
  }
  return mesh.finish()
}

// The local Z axis runs along a short section of twig. Alternating needles
// fan out forward and favour the upper half of the shoot. Each has a dark
// adaxial face and a second face with its own UVs and opposing normals.
function spray(length: number, count: number, variant: number, fine: boolean) {
  const mesh = buffer(),
    r = sequence(390241 + variant * 9937)
  const rand = (lo: number, hi: number) => mix(lo, hi, r())
  const flat = [
      [0, 0.76],
      [1, 0.97],
    ],
    arched = [
      [0, 0.64],
      [0.485, 1.03],
      [1, 0.94],
    ]
  const turn = rand(-0.2, 0.2),
    pitch = rand(0.51, 0.78)
  const twist = rand(-0.22, 0.22),
    stagger = r()
  for (let i = 0; i < count; i++) {
    const stations = (i + variant) % 6 === 3 ? arched : flat
    const sign = (i % 2 === 0 ? 1 : -1) * (stagger > 0.5 ? 1 : -1)
    const elevation = turn * sign + (r() < 0.25 ? rand(0.65, 1.4) : rand(-0.52, 0.41))
    const forward = pitch + rand(-0.21, 0.19)
    // The narrowest twig is a 0.48 mm radius triangular prism at low LOD.
    // Keep the leaf base inside its inscribed circle after instance scaling.
    const root = new V(
      sign * 0.00014 * Math.cos(elevation),
      0.00014 * Math.sin(elevation),
      (length * (i + rand(0.12, 0.88))) / count,
    )
    const dir = new V(
      sign * Math.cos(elevation) * Math.cos(forward),
      Math.sin(elevation) * Math.cos(forward),
      Math.sin(forward),
    )
    const across = new V().crossVectors(dir, UP).normalize()
    const roll = twist * sign + rand(-0.3, 0.3)
    across.applyAxisAngle(dir, roll)
    const bend = new V(sign * rand(-0.1, 0.16), rand(-0.08, 0.2), rand(-0.2, 0.18))
    const size = rand(0.022, 0.034) * (1 - 0.18 * Math.max(0, elevation - 0.6))
    const width = rand(0.00112, 0.00148) * (fine ? 1.15 : 1.29)
    const vigor = rand(0.78, 1.12),
      hue = rand(-0.09, 0.11)
    for (let face = 0; face < 2; face++) {
      const normalDir = face === 0 ? 1 : -1
      // A single clipped triangle per side in the lighter LOD. The UV mask
      // starts at 20% of its length, at the exact branch attachment point.
      if (!fine) {
        const normal = new V().crossVectors(across, dir).normalize()
        const tone = vigor * 0.57
        const start = root.clone().addScaledVector(dir, -0.25 * size)
        const base = mesh.add(
          start,
          normal.clone().multiplyScalar(normalDir),
          face * 0.5 + 0.25,
          0,
          tone,
          tone,
          tone,
        )
        const tip = root.clone().addScaledVector(dir, size)
        for (const side of [-1, 1]) {
          const n = normal
            .clone()
            .addScaledVector(across, side * 0.58)
            .normalize()
            .multiplyScalar(normalDir)
          const p = tip.clone().addScaledVector(across, width * side * 2.38)
          mesh.add(p, n, 0.25 + face * 0.5 + side * 0.232, 1, vigor * (1 + hue), vigor, vigor * (1 - hue))
        }
        mesh.index.push(base, base + (face ? 1 : 2), base + (face ? 2 : 1))
        continue
      }
      for (let j = 0; j < stations.length; j++) {
        const [t, scale] = stations[j]
        const center = root
          .clone()
          .addScaledVector(dir, t * size)
          .addScaledVector(bend, t * (t - 1) * size)
        const tangent = dir
          .clone()
          .addScaledVector(bend, 2 * t - 1)
          .normalize()
        const edge = across.clone().applyAxisAngle(dir, roll * t * 1.8)
        const normal = new V().crossVectors(edge, tangent).normalize()
        const tone = vigor * (0.53 + 0.5 * t)
        let k = 0
        for (const side of [-1, 1]) {
          const p = center.clone().addScaledVector(edge, width * scale * side)
          const n = normal
            .clone()
            .addScaledVector(edge, side * 0.32)
            .normalize()
            .multiplyScalar(normalDir)
          k = mesh.add(p, n, face * 0.5 + 0.25 + 0.232 * side, t, tone * (1 + hue), tone, tone * (1 - hue))
        }
        if (j) {
          if (face) mesh.index.push(k - 3, k - 1, k - 2, k - 2, k - 1, k)
          else mesh.index.push(k - 3, k - 2, k - 1, k - 2, k, k - 1)
        }
      }
    }
  }
  return mesh.finish()
}

const lengths = [0.016, 0.024, 0.034, 0.045, 0.059, 0.075]

interface ShootBatch {
  length: number
  variant: number
  samples: { matrix: THREE.Matrix4; color: THREE.Color }[]
}

function shoots(curves: Strand[], seed: number, fine: boolean) {
  const rand = sequence(seed ^ 0x92c19),
    variants = fine ? 4 : 2
  const batches: ShootBatch[] = Array.from({ length: variants * lengths.length }, (_, j) => ({
    length: lengths[Math.floor(j / variants)],
    variant: j,
    samples: [],
  }))
  let total = 0
  for (const { points, order, tint, collar } of curves) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        f = i / (points.length - 1)
      if (order === 0 && (a.y < 2.035 || b.y > 2.289)) continue
      if (order === 1 && f < 0.24) continue
      if (collar && Math.hypot(a.x, a.z) < 0.106) continue
      const dz = b.clone().sub(a),
        length = dz.length()
      dz.normalize()
      const dx = new V().crossVectors(Math.abs(dz.y) > 0.975 ? EAST : UP, dz).normalize()
      dx.applyAxisAngle(dz, order === 0 ? rand() * tau : (rand() - 0.5) * 0.61)
      const dy = new V().crossVectors(dz, dx)
      let nearest = 0
      while (nearest + 1 < lengths.length && length > (lengths[nearest] + lengths[nearest + 1]) * 0.5)
        nearest++
      const batch = batches[nearest * variants + Math.floor(rand() * variants)]
      // Shaded inner sprays spread farther sideways. Keep the distal ones
      // compact, so the silhouette retains the original separate tips.
      const relative = Math.hypot(a.x, a.z) / (0.115 + 0.68 * clamp((2.28 - a.y) / 1.73, 0, 1))
      const scale = 0.91 + rand() * 0.2 + 0.183 * clamp(0.755 - relative, 0, 0.6)
      const matrix = new THREE.Matrix4()
        .makeBasis(
          dx.multiplyScalar(scale),
          dy.multiplyScalar(scale),
          dz.multiplyScalar(length / batch.length),
        )
        .setPosition(a)
      const light =
        tint * (0.26 + 0.75 * clamp(relative, 0, 1) + 0.12 * f + 0.05 * order) * (order === 0 ? 1.36 : 1)
      const hue = rand() * 0.23 - 0.125
      const color = new THREE.Color(light * (1 + hue), light, light * (1 - hue))
      batch.samples.push({ matrix, color })
      total += batch.length
    }
  }
  return { batches, total }
}

function place(group: THREE.Group, mesh: THREE.Mesh, name: string, kind: string) {
  mesh.name = name
  mesh.geometry.name = name
  mesh.userData.botanical = kind
  mesh.receiveShadow = true
  mesh.castShadow = true
  if (mesh instanceof THREE.InstancedMesh) {
    mesh.computeBoundingBox()
    mesh.computeBoundingSphere()
  }
  group.add(mesh)
}

/** Generate an upright, metre-scale fir. The fork layout is independent of LOD. */
export function buildFir({ seed = 20261225, quality = 'high' } = {}) {
  if (!Number.isInteger(seed)) throw new TypeError('Expected an integer seed')
  if (quality !== 'high' && quality !== 'balanced') throw new RangeError('Unknown fir quality')
  const fine = quality === 'high'
  const { curves, forks, secondaryForks } = growFir(seed)
  const group = new THREE.Group()
  group.name = 'Abies · Nordmann fir'
  const bark = barkGeometry(curves, fine)
  place(group, new THREE.Mesh(bark, woodMaterial(fine)), 'abies-bark', 'bark')
  const foliage = foliageMaterial(fine)
  const { batches, total } = shoots(curves, seed, fine)
  // One in six full-detail blades receives an extra curved midsection.
  // Keep the old crown's needle templates independent of changes to the
  // lower sprays. For unusually dense seeds, cap the overall geometry cost.
  const budget = ((fine ? 1875000 : 649000) - bark.index!.count / 3) / ((fine ? 14 / 3 : 2) * total)
  const countPerMetre = Math.min(fine ? 806 : 576, budget)
  let needleCount = 0
  for (const { length, variant, samples } of batches) {
    if (!samples.length) continue
    const count = Math.max(4, Math.round(length * countPerMetre))
    const geometry = spray(length, count, variant, fine)
    const mesh = new THREE.InstancedMesh(geometry, foliage, samples.length)
    for (let j = 0; j < samples.length; j++) {
      mesh.setMatrixAt(j, samples[j].matrix)
      mesh.setColorAt(j, samples[j].color)
    }
    needleCount += samples.length * count
    place(group, mesh, 'abies-needles-' + variant, 'needle')
  }
  group.userData = { quality, seed, needleCount }
  return { group, forks, secondaryForks, curves }
}
