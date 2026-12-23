import type { OrnamentKind, OrnamentSite } from './arrange.ts'
import { Euler, Group, Quaternion, type Vector3 } from 'three'
import { Batch, TAU, arc, at, frame, random, tube, v, winding } from './ornaments-geometry.ts'
import { surfaces } from './ornaments-surface.ts'
import { makeBell, makeBow, makeStraw } from './ornaments-craft.ts'
import { makeBerry, makeGrass, makeCone } from './ornaments-botany.ts'

type GetBatch = (kind: OrnamentKind, tag: string) => Batch
export interface OrnamentContext {
  high: boolean
  compact: boolean
  unit: number
  x: Vector3
  z: Vector3
  tangent: Vector3
  site: OrnamentSite
  range: (min: number, max: number) => number
  branchRadius: number
  flex: number | ((point: Vector3) => number)
  part: (tag: string) => Batch
  world: (p: Vector3) => Vector3
  setBody: (origin: Vector3, pitch?: number, yaw?: number, roll?: number) => void
  point: (x: number, y: number, z: number) => Vector3
  hang: (eye: Vector3, twisted?: boolean) => void
  center: Vector3
  knot: Vector3
}

const forms = {
  straw: makeStraw,
  grass: makeGrass,
  berry: makeBerry,
  cone: makeCone,
  bell: makeBell,
  bow: makeBow,
}
const weight = { straw: 0.56, bow: 0.48, berry: 0.26, cone: 0.17, bell: 0.14 }
const twine = 0xd0b689

function binding(c: OrnamentContext) {
  const wool = c.part('cotton')
  const axis = c.tangent
  const r = c.branchRadius
  const path = winding(wool, v(), axis, r + 0.81, 2.12, 1.05, twine, c.high, {
    angle: Math.PI * 0.83,
    hint: v(0, 1, 0),
  })
  const knot = path.at(-1)!
  const tip = knot.clone().add(v(2.8, -5.3, 2.1))
  tube(wool, [knot, at(knot, tip, 0.48).add(v(1, -0.1, 0.7)), tip], (t) => 0.86 - 0.36 * t, twine, 4, {
    stretch: 8,
    cap: true,
  })
  return knot
}

// Small bound wire cantilever at the fork. The long drop on the bow is a pair
// of twisted cotton plies, threaded through the knot, not a detached ribbon.
function suspend(c: OrnamentContext, eye: Vector3, twisted: boolean) {
  const cord = c.part('cotton')
  const support = v(eye.x * 0.94, -8 - c.branchRadius * 0.48, eye.z - 1.2)
  const root = c.knot
  const bract = at(root, support, 0.31).add(v(0, 5, 0))
  const bend = at(root, support, 0.86).add(v(0, 5, 1.4))
  const elbow = at(bend, support, 0.47).add(v(0, 0.62, 1.2))
  tube(cord, [root, bract, bend, elbow, support], (t) => 1.65 - 0.31 * t, 0x875b37, c.high ? 6 : 5, {
    stretch: 12,
    cap: true,
  })
  // Fold the end back around the load to keep the cotton drop seated.
  const eyelet = support.clone().add(v(0, 1.35, -1))
  tube(
    cord,
    arc(c.high ? 9 : 6, (t) => eyelet.clone().add(v(0, 2.39 * Math.cos(TAU * t), 2.39 * Math.sin(TAU * t)))),
    0.94,
    0x9e774e,
    c.high ? 5 : 4,
    { stretch: 12 },
  )
  const axis = eye.clone().sub(support)
  const [a, b] = frame(axis, v(1, 0, 0))
  const span = axis.length(),
    turns = Math.max(1.45, span / (twisted ? 12 : 17))
  for (const side of [-1, 1]) {
    const count = Math.ceil(turns * (c.high ? 6 : 4))
    const points = arc(count, (t) => {
      const phi = TAU * turns * t,
        radius = twisted ? 1.03 : 0.97
      return at(support, eye, t)
        .addScaledVector(a, side * radius * Math.cos(phi))
        .addScaledVector(b, side * radius * Math.sin(phi))
    })
    tube(cord, points, twisted ? 1.13 : 1.06, side === 1 ? 0xe0ccb0 : 0xb5895a, c.high ? 5 : 4, {
      stretch: 12,
    })
  }
  winding(cord, at(support, eye, 0.94), axis, 2.08, 1.35, 0.81, 0xb59265, c.high)
}

function context(site: OrnamentSite, seed: number, high: boolean, compact: boolean, getBatch: GetBatch) {
  const random01 = random((seed | 0) ^ Math.imul(site.id + 1, 0x2c1b3c6d))
  const scale = site.scale ?? 1
  const unit = scale * 0.001
  const z = v(site.radial.x, 0, site.radial.z).normalize(),
    x = v(z.z, 0, -z.x)
  const tangent = v(x.dot(site.tangent), site.tangent.y, z.dot(site.tangent)).normalize()
  const mix = (a: number, b: number) => a + (b - a) * random01()
  const rotation = new Quaternion(),
    local = v()
  const center = v()
  const c: OrnamentContext = {
    high,
    compact,
    unit,
    x,
    z,
    tangent,
    site,
    range: mix,
    branchRadius: Math.max(0.48, (site.radius ?? 0.0031) / unit),
    flex:
      site.kind === 'grass'
        ? (point) => 0.08 + 0.89 * Math.min(1, point.length() / 210)
        : weight[site.kind] * mix(0.93, 1.07),
    part(tag) {
      const b = getBatch(site.kind, tag)
      b.ctx = c
      return b
    },
    world(p) {
      return site.position
        .clone()
        .addScaledVector(x, unit * p.x)
        .addScaledVector(z, unit * p.z)
        .add(v(0, unit * p.y, 0))
    },
    setBody(origin, pitch = 0, yaw = 0, roll = 0) {
      center.copy(origin)
      rotation.setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'))
    },
    point(a, b, d) {
      return local.set(a, b, d).applyQuaternion(rotation).add(center).clone()
    },
    hang(eye, twisted = false) {
      suspend(c, eye, twisted)
    },
    center,
    knot: v(),
  }
  c.knot = binding(c)
  return c
}

/** Build all ornaments in the tree's local metre space. Sites and their vectors
 * are read-only. Geometry is sorted into shared single-material draw batches. */
export function buildOrnaments({
  seed = 260125,
  quality = 'high',
  sites = [],
}: { seed?: number; quality?: string; sites?: OrnamentSite[] } = {}) {
  const high = quality !== 'balanced',
    compact = sites.length > 88
  const material = surfaces(high),
    batches = new Map<string, Batch>()
  const get: GetBatch = (kind, tag) => {
    const name = 'abies-' + kind + '-' + tag
    if (!batches.has(name)) batches.set(name, new Batch(name, tag === 'floss' ? 'grass' : tag, material(tag)))
    return batches.get(name)!
  }
  const group = new Group()
  group.name = 'abies-ornaments'
  const ornaments = []
  let triangles = 0
  for (const site of sites) {
    if (!Object.hasOwn(forms, site.kind)) throw new TypeError('Unknown abies decoration: ' + site.kind)
    const c = context(site, seed, high, compact, get)
    forms[site.kind](c)
    const n = Array.from(batches.values()).reduce((sum, b) => sum + b.index.length / 3, 0)
    ornaments.push({
      id: site.id,
      kind: site.kind,
      center: c.world(c.center),
      anchor: site.position.clone(),
      scale: site.scale ?? 1,
      branch: site.branch,
      whorl: site.whorl,
      triangles: n - triangles,
    })
    triangles = n
  }
  for (const batch of batches.values())
    if (batch.count) {
      const mesh = batch.finish()
      if (batch.name.endsWith('-floss')) mesh.castShadow = false
      group.add(mesh)
    }
  group.userData.triangles = triangles
  group.userData.ornamentCount = ornaments.length
  return { group, ornaments }
}
