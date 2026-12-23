import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector2,
  Vector3,
} from 'three'
import type { GinkgoSite } from './arrange.ts'
import { cottonNormal, ginkgoAtlas, sequence } from './ginkgo-surface.ts'

const UP = new Vector3(0, 1, 0)
const TAU = Math.PI * 2
// Bend mostly in the slender stalk. Large weight changes across the blade
// would stretch veins as the wind passes through a deep incision.
const BLADE_FLEX = 0.984
type Batch = ReturnType<typeof batch>
type Atlas = ReturnType<typeof ginkgoAtlas>
type Shape = { width: number; length: number; facing: Vector3; limit: number }
export type Cluster = ReturnType<typeof plant>

const sat = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => ((v = sat(v)), v * v * (3 - 2 * v))

function batch(uvs = false) {
  const positions: number[] = [],
    colors: number[] = [],
    flex: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    normals: number[] = []
  function put(
    p: Vector3,
    dye: Color,
    root: Vector3,
    weight: number,
    u: number,
    v: number,
    normal?: Vector3,
  ) {
    const index = positions.length / 3
    positions.push(p.x, p.y, p.z)
    colors.push(dye.r, dye.g, dye.b)
    flex.push(root.x, root.y, root.z, weight)
    if (uvs) uv.push(u, v)
    if (normal) normals.push(normal.x, normal.y, normal.z)
    return index
  }
  function finish(name: string, material: MeshStandardMaterial) {
    const mesh = new Mesh(new BufferGeometry(), material)
    const geometry = mesh.geometry
    mesh.name = geometry.name = name
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    geometry.setAttribute('aFlex', new Float32BufferAttribute(flex, 4))
    if (uvs) geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    geometry.setIndex(indices)
    if (normals.length) geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    else geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  return {
    put,
    indices,
    finish,
    get count() {
      return positions.length / 3
    },
  }
}

// Join two sector arcs. Extra samples at the margin carry the scallops and
// incisions without packing the same vertex count into the narrow leaf base.
function connect(idx: number[], a: number, m: number, b: number, n: number) {
  let i = 0,
    j = 0
  while (i < m || j < n) {
    if (i < m && (j === n || (i + 1) * n <= (j + 1) * m)) {
      idx.push(a + i, a + i + 1, b + j)
      i++
    } else {
      idx.push(a + i, b + j + 1, b + j)
      j++
    }
  }
}

function arcsFor(high: boolean, count: number, sites: number) {
  // Per blade: petiole tube + arc strips. Per cluster: one continuous tie.
  const left = (high ? 250000 - sites * 192 : 100000 - sites * 84) / count - (high ? 46 : 22)
  const options = high
    ? [
        [8, 16, 24, 32, 40, 48, 64],
        [8, 14, 20, 26, 32, 38, 56],
        [6, 12, 18, 24, 32, 48],
        [6, 10, 14, 20, 26, 46],
        [4, 8, 12, 16, 22, 40],
      ]
    : [
        [6, 10, 14, 20, 26, 40],
        [4, 8, 12, 16, 20, 32],
        [4, 8, 10, 12, 24],
        [4, 6, 10, 20],
      ]
  return options.find((a) => 2 * a.reduce((x, y) => x + y) - a.at(-1)! <= left) ?? options.at(-1)!
}

// The blade shares the end position and wind weight of the petiole.
// Unequal lobes curl around the radial venation.
function blade(
  dst: Batch,
  atlas: Atlas,
  arcs: number[],
  root: Vector3,
  base: Vector3,
  axis: Vector3,
  across: Vector3,
  shape: Shape,
  tile: number,
  rand: () => number,
) {
  const normal = new Vector3().crossVectors(across, axis)
  const { width, length, facing, limit } = shape
  const halfAngle = 0.95 + 0.34 * rand()
  const skew = 0.14 * (rand() - 0.5),
    shoulder = 0.062 * rand()
  const split = rand() < 0.34 ? 0.205 + 0.215 * rand() : 0.055 + 0.135 * rand()
  const splitWidth = 0.073 + 0.16 * rand(),
    bevel = 0.68 + 0.79 * rand()
  const cutX = (0.35 + 0.42 * rand()) * (rand() < 0.5 ? 1 : -1)
  const cutDepth = rand() < 0.57 ? 0.014 + 0.072 * rand() : 0
  const phase = TAU * rand(),
    wave = 3.25 + rand() * 2
  const cup = rand() * 0.131 - 0.068,
    bend = rand() * 0.111 - 0.044
  const twist = rand() * 0.092 - 0.046,
    rolled = rand() * 0.093 - 0.046
  const dye = new Color().setRGB(0.938 + 0.062 * rand(), 0.865 + 0.135 * rand(), 0.79 + 0.21 * rand())
  const x0 = ((tile % 4) + atlas.insetX) / 4,
    dx = (1 - 2 * atlas.insetX) / 4
  const y0 = ((tile >> 2) + atlas.insetY) / 2,
    dy = (1 - 2 * atlas.insetY) / 2
  const pt = new Vector3()
  let prev = dst.put(base, dye, root, BLADE_FLEX, x0 + 0.5 * dx, y0),
    m = 0
  for (let ring = 0; ring < arcs.length; ring++) {
    const n = arcs[ring],
      t = (ring + 1) / arcs.length
    const rim = smooth((t - 0.58) / 0.42)
    const first = dst.count
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        s = 2 * u - 1,
        side = Math.abs(s)
      const a = halfAngle * (s + skew * (1 - s * s) + 0.011 * Math.sin(phase + 4 * s) * t)
      const notch =
        split * sat(1 - side / splitWidth) ** bevel + cutDepth * sat(1 - Math.abs(s - cutX) / 0.066)
      const scallop =
        0.013 * Math.sin(phase + s * 19) +
        0.009 * Math.sin(3 * phase + 41 * s) +
        0.006 * Math.sin(101 * s + phase)
      const r =
        t *
        (1 - notch * (0.5 + 0.5 * t)) *
        (1 + skew * s + 0.024 * Math.cos(phase + 5 * s) - shoulder * s * s + rim * scallop)
      const fanned = 0.64 + 0.36 * smooth(t / 0.81) - 0.025 * rim * side
      const x = (0.5 * width * r * fanned * Math.sin(a)) / Math.sin(halfAngle)
      const y = length * r * Math.cos(a)
      const pleat = Math.sin(wave * Math.PI * s + phase + 0.5 * t + 0.65 * Math.cos(phase + s * 6))
      const curl =
        rolled * smooth((side - 0.68) / 0.32) +
        rim * (0.016 * Math.sin(17 * s + phase) + 0.007 * Math.sin(32 * s + phase))
      const z =
        length *
        r *
        (cup * s * s + bend * r + twist * s * t + 0.015 * pleat + 0.017 * Math.sin(phase + 7 * s - t) + curl)
      pt.copy(across).multiplyScalar(x).addScaledVector(axis, y).addScaledVector(normal, z)
      // A dried, pressed leaf can flex between its neighbours. Limit the
      // displacement along their common normal, preserving the curl in-plane.
      const depth = pt.dot(facing),
        free = 0.52 * limit
      if (Math.abs(depth) > free) {
        const room = limit - free
        const amount = free + room * Math.tanh((Math.abs(depth) - free) / room)
        pt.addScaledVector(facing, Math.sign(depth) * amount - depth)
      }
      pt.add(base)
      const weight = BLADE_FLEX + (1 - BLADE_FLEX) * smooth(t / 0.72)
      dst.put(pt, dye, root, weight, x0 + dx * u, y0 + dy * t)
    }
    connect(dst.indices, prev, m, first, n)
    prev = first
    m = n
  }
}

// Rotation-minimising frames keep a thin petiole continuous through a curve.
function tube(
  dst: Batch,
  root: Vector3,
  points: Vector3[],
  sides: number,
  radii: number[],
  tints: Color[],
  weights: number[] | null,
  hint: Vector3,
) {
  const tangent = new Vector3(),
    binormal = new Vector3()
  const axis = hint.clone(),
    pos = new Vector3(),
    normal = new Vector3()
  const seam = !weights
  let prev = dst.count
  for (let j = 0; j < points.length; j++) {
    tangent.subVectors(points[Math.min(j + 1, points.length - 1)], points[Math.max(j - 1, 0)]).normalize()
    axis.addScaledVector(tangent, -axis.dot(tangent))
    if (axis.lengthSq() < 1e-8) {
      axis.copy(Math.abs(tangent.y) < 0.8 ? UP : new Vector3(1, 0, 0))
      axis.addScaledVector(tangent, -axis.dot(tangent))
    }
    axis.normalize()
    binormal.crossVectors(tangent, axis)
    const current = dst.count
    for (let i = 0; i < sides + Number(seam); i++) {
      const a = (TAU * i) / sides
      normal.copy(axis).multiplyScalar(Math.cos(a)).addScaledVector(binormal, Math.sin(a))
      pos.copy(points[j]).addScaledVector(normal, radii[j])
      dst.put(pos, tints[j], root, weights ? weights[j] : 0, i / sides, j / (points.length - 1), normal)
      if (j && i < sides) {
        const k = seam ? i + 1 : (i + 1) % sides
        dst.indices.push(prev + i, prev + k, current + i, prev + k, current + k, current + i)
      }
    }
    if (weights && !j) {
      // The clipped ends face into the crown behind the binding.
      for (let i = 1; i + 1 < sides; i++) dst.indices.push(current, current + i + 1, current + i)
    }
    prev = current
  }
  if (weights) {
    // Cap the stalk exactly at the first vertex of its blade.
    const tip = dst.put(points.at(-1)!, tints.at(-1)!, root, BLADE_FLEX, 0, 0, tangent)
    for (let i = 0; i < sides; i++) dst.indices.push(prev + i, prev + ((i + 1) % sides), tip)
  }
}

function petiole(
  dst: Batch,
  high: boolean,
  site: GinkgoSite,
  stem: Vector3,
  base: Vector3,
  direction: Vector3,
  side: Vector3,
  size: number,
  rand: () => number,
) {
  const root = site.position,
    along = site.tangent
  const start = stem.clone().addScaledVector(along, -(0.0046 + rand() * 0.002) * size)
  const bend = stem.clone().addScaledVector(along, 0.0034 * size)
  const center = bend
    .clone()
    .lerp(base, 0.27)
    .addScaledVector(along, 0.004 * size)
  const joint = base
    .clone()
    .lerp(bend, 0.12)
    .addScaledVector(direction, -0.0055 * size)
  const points = [start, bend],
    weights = [0, 0]
  const n = high ? 4 : 2
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      w = 1 - t
    points.push(
      bend
        .clone()
        .multiplyScalar(w ** 3)
        .addScaledVector(center, 3 * t * w ** 2)
        .addScaledVector(joint, 3 * w * t ** 2)
        .addScaledVector(base, t ** 3),
    )
    weights.push(BLADE_FLEX * (1 - (1 - t) ** 3))
  }
  const width = (0.00054 + rand() * 0.00006) * size
  const radii = points.map((_, i) => width * (1 - (0.34 * i) / (n + 1)))
  const dry = new Color(0x876130),
    young = new Color(0xcba038)
  const tints = points.map((_, i) => dry.clone().lerp(young, i / (n + 1)))
  tube(dst, root, points, high ? 4 : 3, radii, tints, weights, side)
}

// The branch and the parallel section of the stems share one wrap.
// Tuck both tails against the interior of the crown.
function binding(
  dst: Batch,
  high: boolean,
  site: GinkgoSite,
  side: Vector3,
  top: Vector3,
  radius: number,
  bundle: number,
  rand: () => number,
) {
  const points = [],
    radii = [],
    tints = []
  const turns = 2.03,
    steps = high ? 24 : 14
  const width = 0.00043 * (0.8 + 0.2 * site.scale)
  const rx = Math.max(radius, bundle) + 0.83 * width
  const ry = radius + bundle + 0.31 * width
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const a = TAU * (turns * t - 0.265)
    const tuck = i === 0 || i === steps ? 0.7 : 1
    const along = (0.0022 * (t - 0.55) + 0.00041 * Math.sin(a + 1)) * site.scale
    const point = site.position
      .clone()
      .addScaledVector(site.tangent, along)
      .addScaledVector(side, rx * Math.cos(a) * tuck)
      .addScaledVector(top, bundle + ry * Math.sin(a) * tuck)
    points.push(point)
    radii.push(width * (0.94 + 0.1 * rand()))
    tints.push(new Color(0x4c2a19).multiplyScalar(0.74 + 0.49 * rand()))
  }
  tube(dst, site.position, points, high ? 4 : 3, radii, tints, null, site.tangent)
}

function plant(
  site: GinkgoSite,
  seed: number,
  high: boolean,
  atlas: Atlas,
  arcs: number[],
  blades: Batch,
  stems: Batch,
  thread: Batch,
) {
  const { count, position, tangent, radial, scale, tilt: fanTilt = 0 } = site
  if (!Number.isFinite(fanTilt)) throw new RangeError('Expected site.tilt in radians')
  const rand = sequence(seed ^ Math.imul(site.id + 1, 0x9e3779b1))
  const side = new Vector3().crossVectors(UP, tangent)
  if (side.lengthSq() < 1e-8) side.crossVectors(UP, radial)
  side.normalize()
  const top = new Vector3().crossVectors(tangent, side).normalize()
  const branchRadius = site.radius ?? 0.0024
  // Pack three to six cut stalks around the tie. The seventh fills its core.
  const outer = Math.min(6, count),
    ringRadius = (scale * 0.00057) / Math.sin(Math.PI / outer)
  const bundle = ringRadius + 0.00053 * scale
  const seat = position.clone().addScaledVector(top, branchRadius + bundle)
  const heading = radial.clone().applyAxisAngle(UP, (rand() - 0.5) * 0.5)
  const lateral = new Vector3().crossVectors(UP, heading).normalize()
  const sweep = 0.7 + 0.28 * rand(),
    lean = (rand() - 0.5) * 0.54
  const rearCount = count >= 6 ? 4 : 3
  const center = new Vector3(),
    baseMean = new Vector3()
  const tileOffset = Math.floor(rand() * 8)
  // Some fans cup the light from above, others tip down with the garland.
  const pitch = -0.315 + rand() * 0.57
  const facing = heading.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(UP, -Math.sin(pitch))
  const rise = UP.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(heading, Math.sin(pitch))
  const step = scale * Math.min(0.011, 0.032 / (count - 1))
  const order = Array.from({ length: count }, (_, i) => i)
  // Interleave neighbouring stalks within each row instead of laying them
  // on a single plane. Every blade occupies a disjoint interval in depth.
  for (let i = 0; i < count; i++) {
    const end = i < rearCount ? rearCount : count
    const j = i + Math.floor(rand() * (end - i))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const offset = blades.indices.length / 3
  const stemVertexStart = stems.count,
    bladeVertexStart = blades.count
  const fanGuides = []
  binding(thread, high, site, side, top, branchRadius, bundle, sequence(seed + site.id))
  for (let i = 0; i < count; i++) {
    const front = i >= rearCount
    const n = front ? count - rearCount : rearCount,
      j = front ? i - rearCount : i
    let slot = n === 1 ? (rand() - 0.5) * 0.83 : ((2 * j) / (n - 1) - 1) * (front ? 0.71 : 1)
    slot += (rand() - 0.5) * 0.24
    const size = scale * ((front ? 0.78 : 0.94) + 0.19 * rand() - 0.082 * Math.abs(slot))
    const width = (0.069 + 0.015 * rand()) * size,
      length = (0.049 + 0.011 * rand()) * size
    const roll = lean + slot * sweep + (rand() - 0.5) * 0.21
    const tilt = pitch + 0.148 * (rand() - 0.5)
    const dir = heading.clone().applyAxisAngle(UP, 0.043 * slot + (rand() - 0.5) * 0.094)
    const right = new Vector3().crossVectors(UP, dir)
    const lift = UP.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(dir, Math.sin(tilt))
    const axis = lift.clone().multiplyScalar(Math.cos(roll)).addScaledVector(right, Math.sin(roll))
    const across = right.clone().multiplyScalar(Math.cos(roll)).addScaledVector(lift, -Math.sin(roll))
    const r = i === outer ? 0 : ringRadius,
      angle = TAU * (i / outer - 0.25)
    const root = seat
      .clone()
      .addScaledVector(side, r * Math.cos(angle))
      .addScaledVector(top, r * Math.sin(angle))
    const base = seat
      .clone()
      .addScaledVector(facing, scale * 0.046 + step * (order[i] - (count - 1) * 0.5))
      .addScaledVector(lateral, scale * (0.021 * slot + (rand() - 0.5) * 0.007))
      .addScaledVector(rise, scale * ((front ? 0.021 : 0.037) - 0.009 * Math.abs(slot) + rand() * 0.009))
    // Turn the whole fan about the common stalk seat. Keep the cut ends and
    // winding on the branch, then regrow the petioles to their rotated tips.
    if (fanTilt) {
      base.sub(seat).applyAxisAngle(facing, fanTilt).add(seat)
      axis.applyAxisAngle(facing, fanTilt)
      across.applyAxisAngle(facing, fanTilt)
    }
    if (site.pull) base.add(site.pull)
    petiole(stems, high, site, root, base, axis, side, scale, rand)
    fanGuides.push({ base, axis, across, width, length })
    blade(
      blades,
      atlas,
      arcs,
      position,
      base,
      axis,
      across,
      { width, length, facing, limit: 0.44 * step },
      (tileOffset + 5 * i) % 8,
      rand,
    )
    center.add(base).addScaledVector(axis, length * 0.58)
    baseMean.add(base)
  }
  center.multiplyScalar(1 / count)
  baseMean.multiplyScalar(1 / count)
  return {
    id: site.id,
    count,
    center,
    anchor: position.clone(),
    baseMean,
    facing,
    branch: site.branch,
    whorl: site.whorl,
    scale,
    site,
    fanGuides,
    stemSides: high ? 4 : 3,
    stemVertexStart,
    stemVertexCount: stems.count - stemVertexStart,
    bladeVertexStart,
    bladeVertexCount: blades.count - bladeVertexStart,
    faceStart: offset,
    faceCount: blades.indices.length / 3 - offset,
  }
}

/** Synchronous, seeded branch decorations in the tree's local metre frame. */
export function buildGinkgo({
  seed = 1,
  quality = 'high',
  sites = [],
}: { seed?: number; quality?: string; sites?: GinkgoSite[] } = {}) {
  const group = new Group()
  group.name = 'abies-ginkgo-clusters'
  if (sites.some(({ count }) => !Number.isInteger(count) || count < 3 || count > 7)) {
    throw new RangeError('Expected 3 to 7 ginkgo leaves per site')
  }
  const count = sites.reduce((sum, site) => sum + site.count, 0)
  if (!count) return { group, clusters: [] }
  const high = quality !== 'balanced'
  const atlas = ginkgoAtlas(high),
    arcs = arcsFor(high, count, sites.length)
  const blades = batch(true),
    stems = batch(),
    thread = batch(true)
  const clusters = sites.map((site) => plant(site, seed, high, atlas, arcs, blades, stems, thread))
  const foliage = blades.finish(
    'abies-ginkgo-blades',
    new MeshStandardMaterial({
      name: 'Ginkgo · autumn lamina',
      map: atlas.map,
      normalMap: atlas.normalMap,
      normalScale: new Vector2(0.9, 0.72),
      side: DoubleSide,
      roughness: 0.592,
      roughnessMap: atlas.roughnessMap,
      vertexColors: true,
    }),
  )
  foliage.userData.botanical = 'ginkgo'
  const handles = stems.finish(
    'abies-ginkgo-petioles',
    new MeshStandardMaterial({
      name: 'Ginkgo · tied petioles',
      vertexColors: true,
      roughness: 0.81,
    }),
  )
  const ties = thread.finish(
    'abies-ginkgo-cotton',
    new MeshStandardMaterial({
      name: 'Ginkgo · chestnut cotton',
      vertexColors: true,
      roughness: 0.89,
      normalMap: cottonNormal(),
    }),
  )
  group.add(foliage, handles, ties)
  return { group, clusters }
}
