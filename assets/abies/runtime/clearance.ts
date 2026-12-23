import { Vector3, Quaternion, Matrix4, Mesh, InstancedMesh, type Group, type BufferGeometry } from 'three'
import type { Strand } from './fir-growth.ts'
import type { buildFir } from './fir.ts'
import type { buildGinkgo, Cluster } from './ginkgo.ts'

type Foliage = ReturnType<typeof buildGinkgo>
export interface Fit {
  count: number
  moved: number
  meanShift: number
  maxShift: number
  adjustedSprays: number
  gatheredSprays: number
}
interface FanPlane {
  p: Vector3
  n: Vector3
  x: Vector3
  y: Vector3
  w: number
  h: number
}

// One static fitting pass, in tree-local metres. Move the fans at their
// stalks first, then turn obstructing sprays around their original axes.
// Wood, needle roots along each shoot, and the cotton knots stay put.
const fitted = new WeakMap<Foliage, Fit>()
const grid = (x: number) => Math.floor(x / 0.12)
const key = (x: number, y: number, z: number) => x + y * 128 + z * 16384

function indexWood(curves: Strand[]) {
  const buckets = new Map<number, number[]>(),
    p = new Vector3()
  const weight = [3, 2.4, 1.49, 1]
  for (const { order, points } of curves)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        n = Math.ceil(a.distanceTo(b) / 0.01)
      for (let j = 0; j < n; j++) {
        p.lerpVectors(a, b, (j + 0.5) / n)
        const id = key(grid(p.x), grid(p.y), grid(p.z))
        let cell = buckets.get(id)
        if (!cell) buckets.set(id, (cell = []))
        cell.push(p.x, p.y, p.z, weight[order])
      }
    }
  return buckets
}

// Represent each individual blade by an ellipse in the common fan plane.
// For nearby bundles, use the two projected disc extents to keep those
// ellipses separated even when the faces meet at an oblique angle.
function envelopes(cluster: Cluster, clusters: Cluster[], right: Vector3, up: Vector3) {
  const { center, scale, facing } = cluster
  const own = new Vector3(),
    d = new Vector3(),
    guides: number[] = [],
    neighbours: number[] = []
  for (const f of cluster.fanGuides) {
    own.copy(f.base).addScaledVector(f.axis, 0.58 * f.length)
    d.subVectors(own, center).multiplyScalar(1 / scale)
    const w = (0.48 * f.width) / scale,
      h = (0.46 * f.length) / scale
    guides.push(
      d.dot(right),
      d.dot(up),
      d.dot(facing),
      1 / (w + 0.018) ** 2,
      1 / (h + 0.016) ** 2,
      1 / (w + 0.001) ** 2,
      1 / (h + 0.001) ** 2,
      f.axis.dot(up),
      f.axis.dot(right),
    )
    for (const other of clusters) {
      if (other === cluster || other.center.distanceToSquared(center) >= 0.044) continue
      const nx = other.facing.dot(right),
        ny = other.facing.dot(up),
        nz = other.facing.dot(facing)
      const sin = Math.sqrt(Math.max(0, 1 - nz * nz))
      const r1 = (Math.max(f.length, f.width) * 0.49) / scale
      for (const g of other.fanGuides) {
        d.copy(g.base)
          .addScaledVector(g.axis, 0.58 * g.length)
          .sub(own)
          .multiplyScalar(1 / scale)
        const r2 = (Math.max(g.width, g.length) * 0.49) / scale
        if (d.lengthSq() > (r1 + r2 + 0.036) ** 2) continue
        // Both fans can curl towards the other. Include their combined
        // corrugation (about 4 mm each) in the two normal projections.
        neighbours.push(
          d.dot(right),
          d.dot(up),
          d.dot(facing),
          nx,
          ny,
          nz,
          0.008 + r1 * sin,
          0.008 + r2 * sin,
          (r1 + r2) ** 2,
        )
      }
    }
  }
  return { guides, neighbours }
}

function positionFor(cluster: Cluster, clusters: Cluster[], wood: ReturnType<typeof indexWood>) {
  const { center, scale, facing } = cluster
  const p = new Vector3(),
    right = new Vector3(facing.z, 0, -facing.x).normalize()
  const up = new Vector3().crossVectors(facing, right)
  const span = 0.16 * scale + 0.025,
    samples: number[] = [],
    near: number[] = []
  for (let x = grid(center.x - span); x <= grid(center.x + span); x++)
    for (let y = grid(center.y - span); y <= grid(center.y + span); y++)
      for (let z = grid(center.z - span); z <= grid(center.z + span); z++) {
        const cell = wood.get(key(x, y, z))
        if (!cell) continue
        for (let j = 0; j < cell.length; j += 4) {
          p.set(cell[j] - center.x, cell[j + 1] - center.y, cell[j + 2] - center.z)
          if (p.lengthSq() > span * span) continue
          p.multiplyScalar(1 / scale)
          const u = p.dot(right),
            v = p.dot(up),
            w = p.dot(facing)
          if (Math.abs(u) < 0.155 && Math.abs(v) < 0.105 && Math.abs(w) < 0.092) {
            samples.push(u, v, w, cell[j + 3])
          }
        }
      }
  for (const other of clusters)
    if (other !== cluster) {
      p.subVectors(other.center, center).multiplyScalar(1 / scale)
      const d = p.length()
      if (d < 0.165)
        near.push(p.dot(right), p.dot(up), p.dot(facing), Math.min(d, 0.044 * (1 + other.scale / scale)))
    }
  p.subVectors(cluster.baseMean, cluster.anchor).multiplyScalar(1 / scale)
  const sx = p.dot(right),
    sy = p.dot(up),
    sz = p.dot(facing),
    len = p.length()
  const { guides, neighbours } = envelopes(cluster, clusters, right, up)
  function cost(x: number, y: number, z: number, limit: number) {
    const d2 = x * x + y * y + z * z
    const length2 = (x + sx) ** 2 + (y + sy) ** 2 + (z + sz) ** 2
    if (
      d2 > 0.033 ** 2 ||
      d2 * scale * scale > 0.034 ** 2 ||
      y < -0.011 ||
      z < -0.012 ||
      length2 > (len + 0.025) ** 2 ||
      length2 < (len - 0.008) ** 2
    )
      return Infinity
    let score = 420 * d2 + 52 * Math.max(0, length2 - len * len)
    for (let i = 0; i < near.length; i += 4) {
      const d = Math.sqrt((near[i] - x) ** 2 + (near[i + 1] - y) ** 2 + (near[i + 2] - z) ** 2)
      const min = near[i + 3]
      if (d < min - 0.013) return Infinity
      if (d < min) score += 25000 * (min - d) ** 2
    }
    for (let j = 0; j < neighbours.length; j += 9) {
      const w = neighbours[j + 2] - z
      const q = neighbours[j + 7] - Math.abs(w)
      if (q <= 0) continue
      const u = neighbours[j] - x,
        v = neighbours[j + 1] - y
      const gap = neighbours[j + 8] - u * u - v * v - w * w
      if (gap <= 0) continue
      const r =
        neighbours[j + 6] - Math.abs(u * neighbours[j + 3] + v * neighbours[j + 4] + w * neighbours[j + 5])
      if (r > 0) score += 2550 * Math.min(q, r, gap * 7)
      if (score >= limit) return score
    }
    // Compare nested ellipses for hard wood and the softer needle volume.
    for (let i = 0; i < samples.length; i += 4) {
      const dz = samples[i + 2] - z
      if (Math.abs(dz) > 0.043) continue
      const dy = samples[i + 1] - y
      // A tilted blade can reach above the centre of the bouquet by the
      // distance to its own centre plus half its width and the needle span.
      if (Math.abs(dy) > 0.093) continue
      const dx = samples[i] - x
      if (Math.abs(dx) > 0.11) continue
      let risk = 0
      for (let j = 0; j < guides.length; j += 9) {
        const g = dz - guides[j + 2]
        if (Math.abs(g) > 0.027) continue
        const a = dx - guides[j],
          b = dy - guides[j + 1]
        const u2 = (a * guides[j + 7] - b * guides[j + 8]) ** 2
        const v2 = (b * guides[j + 7] + a * guides[j + 8]) ** 2
        const contact = 1 - (g / 0.027) ** 2 - u2 * guides[j + 3] - v2 * guides[j + 4]
        if (contact <= 0) continue
        const trunk = 1 - (g / 0.008) ** 2 - u2 * guides[j + 5] - v2 * guides[j + 6]
        risk += contact * contact + 10 * Math.max(0, trunk)
      }
      score += samples[i + 3] * risk
      if (score >= limit) break
    }
    return score
  }
  let best = cost(0, 0, 0, Infinity),
    a = 0,
    b = 0,
    c = 0
  function probe(x: number, y: number, z: number) {
    const score = cost(x, y, z, best)
    if (score < best) {
      best = score
      a = x
      b = y
      c = z
    }
  }
  if (best > 0.04) {
    for (let i = -2; i <= 2; i++)
      for (let j = -1; j <= 3; j++)
        for (let k = -1; k <= 2; k++) {
          probe(i * 0.013, j * 0.01, k * 0.011)
        }
    for (const h of [0.006, 0.003, 0.0015]) {
      const u = a,
        v = b,
        w = c
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (let k = -1; k <= 1; k++) {
            probe(u + h * i, v + h * j, w + h * k)
          }
    }
  }
  return right
    .multiplyScalar(a * scale)
    .addScaledVector(up, b * scale)
    .addScaledVector(facing, c * scale)
}

// Match the two control weights of the original cubic petiole in ginkgo.ts.
// The first two rings remain bound. Rotate subsequent cross-sections about
// their own centres so the stalk keeps a circular profile and unit normals.
function bendStalks(cluster: Cluster, geometry: BufferGeometry, delta: Vector3) {
  const stride = cluster.stemVertexCount / cluster.count
  const sides = cluster.stemSides,
    rings = (stride - 1) / sides
  const { position, normal } = geometry.attributes
  const origins = [],
    offset = []
  for (let j = 0; j < rings; j++) {
    origins.push(new Vector3())
    const t = Math.max(0, (j - 1) / (rings - 2)),
      u = 1 - t
    offset.push(0.27 * 3 * t * u * u + 0.88 * 3 * t * t * u + t * t * t)
  }
  const src = new Vector3(),
    dst = new Vector3(),
    p = new Vector3(),
    rotation = new Quaternion()
  for (let i = 0; i < cluster.count; i++) {
    const start = cluster.stemVertexStart + i * stride
    for (let j = 0; j < rings; j++) {
      const center = origins[j].set(0, 0, 0)
      for (let k = 0; k < sides; k++) center.add(p.fromBufferAttribute(position, start + j * sides + k))
      center.multiplyScalar(1 / sides)
    }
    for (let j = 2; j < rings; j++) {
      const before = j - 1,
        after = Math.min(j + 1, rings - 1)
      src.subVectors(origins[after], origins[before])
      dst.copy(src).addScaledVector(delta, offset[after] - offset[before])
      rotation.setFromUnitVectors(src.normalize(), dst.normalize())
      for (let k = 0; k < sides; k++) {
        const vertex = start + j * sides + k
        p.fromBufferAttribute(position, vertex)
          .sub(origins[j])
          .applyQuaternion(rotation)
          .add(origins[j])
          .addScaledVector(delta, offset[j])
        position.setXYZ(vertex, p.x, p.y, p.z)
        p.fromBufferAttribute(normal, vertex).applyQuaternion(rotation)
        normal.setXYZ(vertex, p.x, p.y, p.z)
      }
    }
    const cap = start + stride - 1
    p.fromBufferAttribute(position, cap).add(delta)
    position.setXYZ(cap, p.x, p.y, p.z)
    p.fromBufferAttribute(normal, cap).applyQuaternion(rotation)
    normal.setXYZ(cap, p.x, p.y, p.z)
  }
}

function indexFans(clusters: Cluster[]) {
  const bins = new Map<number, FanPlane[]>()
  for (const c of clusters)
    for (const f of c.fanGuides) {
      const p = f.base.clone().addScaledVector(f.axis, 0.59 * f.length)
      // The knot gives the whole cluster its bearing. A single fan can lean
      // away from it; use that blade's own plane when a needle brushes past.
      const n = f.across.clone().cross(f.axis).normalize()
      const face = { p, n, x: f.across, y: f.axis, w: 0.51 * f.width, h: 0.46 * f.length }
      const r = Math.max(face.w, face.h) + 0.084
      for (let x = grid(p.x - r); x <= grid(p.x + r); x++)
        for (let y = grid(p.y - r); y <= grid(p.y + r); y++)
          for (let z = grid(p.z - r); z <= grid(p.z + r); z++) {
            const id = key(x, y, z)
            if (!bins.has(id)) bins.set(id, [])
            bins.get(id)!.push(face)
          }
    }
  return bins
}

// Blade centre lines in one shared, untransformed needle template.
function bladeLines(geometry: BufferGeometry, fine: boolean) {
  const { position, uv } = geometry.attributes
  const tip = new Vector3(),
    p = new Vector3(),
    lines = []
  for (let i = 0; i < position.count;) {
    const stride = fine ? (uv.getY(i + 2) === 1 ? 4 : 6) : 3
    if (uv.getX(i) < 0.5) {
      tip
        .fromBufferAttribute(position, i + stride - 2)
        .lerp(p.fromBufferAttribute(position, i + stride - 1), 0.5)
      const z = fine ? (position.getZ(i) + position.getZ(i + 1)) * 0.5 : position.getZ(i) * 0.8 + tip.z * 0.2
      lines.push(z, tip.x, tip.y, tip.z)
    }
    i += stride
  }
  return lines
}

// For each spray, express the fan plane and its two axes in local twig
// coordinates once. A trial rotation only needs a segment / plane test.
function overlap(lines: number[], faces: number[], angle: number, scale: number, limit: number) {
  const cs = Math.cos(angle) * scale,
    sn = Math.sin(angle) * scale
  let value = Math.abs(angle) * 0.12 + (1 - scale) * 0.74
  for (let i = 0; i < faces.length; i += 12)
    for (let j = 0; j < lines.length; j += 4) {
      const z = lines[j],
        x = lines[j + 1] * cs - lines[j + 2] * sn,
        y = lines[j + 1] * sn + lines[j + 2] * cs
      const a = faces[i] + faces[i + 3] * z
      const b = faces[i] + faces[i + 1] * x + faces[i + 2] * y + faces[i + 3] * lines[j + 3]
      if (a * b >= 0) continue
      const t = a / (a - b),
        u = x * t,
        v = y * t,
        w = z + (lines[j + 3] - z) * t
      const dx = faces[i + 4] + faces[i + 5] * u + faces[i + 6] * v + faces[i + 7] * w
      const dy = faces[i + 8] + faces[i + 9] * u + faces[i + 10] * v + faces[i + 11] * w
      const edge = 1 - dx * dx - dy * dy
      if (edge > -0.12) value += 0.5 + edge
      if (value >= limit) return value
    }
  return value
}

function partNeedles(tree: Group, clusters: Cluster[], stats: Fit) {
  const bins = indexFans(clusters)
  const x = new Vector3(),
    y = x.clone(),
    z = x.clone(),
    origin = x.clone(),
    d = x.clone()
  const m = new Matrix4(),
    local = new Matrix4(),
    faces = []
  const angles = [0, 0.18, -0.18, 0.35, -0.35, 0.52, -0.52, 0.68, -0.68, 0.86, -0.86]
  const scales = [1, 0.87, 0.75, 0.64, 0.57]
  for (const mesh of tree.children) {
    if (!(mesh instanceof InstancedMesh) || mesh.userData.botanical !== 'needle') continue
    const lines = bladeLines(mesh.geometry, tree.userData.quality === 'high')
    let changed = false
    for (let j = 0; j < mesh.count; j++) {
      mesh.getMatrixAt(j, m)
      origin.setFromMatrixPosition(m)
      const nearby = bins.get(key(grid(origin.x), grid(origin.y), grid(origin.z)))
      if (!nearby) continue
      x.setFromMatrixColumn(m, 0)
      y.setFromMatrixColumn(m, 1)
      z.setFromMatrixColumn(m, 2)
      faces.length = 0
      for (const g of nearby) {
        d.subVectors(origin, g.p)
        if (d.lengthSq() > 0.145 ** 2) continue
        const dist = d.dot(g.n),
          end = dist + z.dot(g.n) * 0.074
        if (Math.min(dist, end) > 0.042 || Math.max(dist, end) < -0.042) continue
        faces.push(
          dist,
          x.dot(g.n),
          y.dot(g.n),
          z.dot(g.n),
          d.dot(g.x) / g.w,
          x.dot(g.x) / g.w,
          y.dot(g.x) / g.w,
          z.dot(g.x) / g.w,
          d.dot(g.y) / g.h,
          x.dot(g.y) / g.h,
          y.dot(g.y) / g.h,
          z.dot(g.y) / g.h,
        )
      }
      if (!faces.length) continue
      let best = overlap(lines, faces, 0, 1, Infinity),
        angle = 0,
        scale = 1
      if (!best) continue
      for (const s of scales)
        for (const a of angles) {
          if (!a && s === 1) continue
          const value = overlap(lines, faces, a, s, best)
          if (value < best) {
            best = value
            angle = a
            scale = s
          }
        }
      if (!angle && scale === 1) continue
      stats.adjustedSprays++
      if (scale < 1) stats.gatheredSprays++
      // Local Z is the woody axis. A rotation and equal XY scales keep
      // the template attached and the instance exportable as TRS.
      local.makeRotationZ(angle).scale(d.set(scale, scale, 1))
      mesh.setMatrixAt(j, m.multiply(local))
      changed = true
    }
    if (changed) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingBox()
      mesh.computeBoundingSphere()
    }
  }
}

/** Call once after building both parts, before wind and shadow bounds. */
export function settleFir(fir: ReturnType<typeof buildFir>, leaves: Foliage) {
  const cached = fitted.get(leaves)
  if (cached) return cached
  const { group, clusters } = leaves
  const stats = {
    count: clusters.length,
    moved: 0,
    meanShift: 0,
    maxShift: 0,
    adjustedSprays: 0,
    gatheredSprays: 0,
  }
  if (!clusters.length) return stats
  function geometry(name: string): BufferGeometry {
    const mesh = group.getObjectByName(name)
    if (!(mesh instanceof Mesh)) throw new Error('Missing ginkgo mesh: ' + name)
    return mesh.geometry
  }
  const blades = geometry('abies-ginkgo-blades')
  const stems = geometry('abies-ginkgo-petioles')
  const wood = indexWood(fir.curves)
  const p = new Vector3(),
    position = blades.attributes.position
  for (const cluster of clusters) {
    const d = positionFor(cluster, clusters, wood)
    const len = d.length()
    if (len === 0) continue
    stats.moved++
    stats.meanShift += len / clusters.length
    stats.maxShift = Math.max(stats.maxShift, len)
    const end = cluster.bladeVertexStart + cluster.bladeVertexCount
    for (let i = cluster.bladeVertexStart; i < end; i++) {
      p.fromBufferAttribute(position, i).add(d)
      position.setXYZ(i, p.x, p.y, p.z)
    }
    bendStalks(cluster, stems, d)
    for (const f of cluster.fanGuides) f.base.add(d)
    cluster.center.add(d)
    cluster.baseMean.add(d)
  }
  stems.attributes.normal.needsUpdate = true
  for (const g of [stems, blades]) {
    g.attributes.position.needsUpdate = true
    g.computeBoundingBox()
    g.computeBoundingSphere()
  }
  partNeedles(fir.group, clusters, stats)
  fitted.set(leaves, stats)
  return stats
}
