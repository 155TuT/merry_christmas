import * as T from 'three'
import { Batch, TAU, random, noise, surface, mapOf } from './craft.ts'

const H = 0.3,
  stakes = 32,
  rows = 16,
  rim = 0.0117
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const point = (a: number, y: number, r: number) => v(Math.sin(a) * r, y, Math.cos(a) * r)

// UV runs along the cane. Longitudinal pores interrupt the finer pale fibres
// and contribute to the local roughness as well as the normal map.
interface CaneStation {
  a: number
  p: T.Vector3
  width: number
  depth: number
  shade: number
  twist: number
  u: number
  t: number
}

function caneSurface(seed: number, high: boolean) {
  const w = high ? 512 : 256,
    h = high ? 128 : 64
  const N = noise(seed + 402),
    rng = random(seed + 477)
  const orm = new Uint8Array(w * h * 4)
  const maps = surface('Honey rattan', w, h, (u, t, i, j) => {
    const grain = t + 0.024 * N(u, t, 3, 3) + 0.009 * N(u, t, 7, 5)
    const vein = N(u, grain, 8, 47),
      streak = N(u, grain, 3, 19)
    const pore = Math.max(0, N(u, grain, 22, 51) + 0.34 * vein - 0.4)
    const split = Math.max(0, streak + 0.36 * N(u, grain, 5, 13) - 0.52)
    const fleck = rng() - 0.5
    const L =
      0.98 + 0.084 * streak + 0.104 * vein + 0.066 * N(u, t, 4, 7) + 0.08 * fleck - 0.27 * pore - 0.34 * split
    orm.set([255, Math.min(255, 217 + 18 * streak + 26 * pore + 13 * fleck), 255, 255], 4 * (j * w + i))
    return [
      215 * L,
      151 * L + 5 * vein,
      91 * L + 7 * streak,
      0.27 * vein - 0.57 * pore - 0.75 * split + 0.12 * fleck,
    ]
  })
  return new T.MeshStandardMaterial({
    name: 'Split honey rattan',
    ...maps,
    normalScale: new T.Vector2(0.79, 0.79),
    roughness: 0.84,
    roughnessMap: mapOf('Rattan roughness', orm, w, h),
  })
}

// Each station is a rounded ellipse with its long side following the wall.
// End sections on the stakes sit inside the plait. Circumferential runs
// duplicate the seam so normals and colour meet, with integral UV periods.
function cane(batch: Batch, path: CaneStation[], sides: number, dye: T.Color, closed = true) {
  const end = path.length - 1
  const start = batch.p.length / 3
  const axis = v(),
    out = v(),
    across = v(),
    p = v(),
    normal = v(),
    tint = new T.Color()
  let length = 0
  for (let i = 1; i <= end; i++) length += path[i].p.distanceTo(path[i - 1].p)
  const tiles = Math.max(1, Math.round(length / 0.145))
  let run = 0
  for (let i = 0; i <= end; i++) {
    const item = path[i],
      { p: centre, a, depth, width, shade, twist } = item
    if (i) run += centre.distanceTo(path[i - 1].p)
    axis
      .subVectors(
        path[i === end ? (closed ? 1 : end) : i + 1].p,
        path[i === 0 ? (closed ? end - 1 : 0) : i - 1].p,
      )
      .normalize()
    out.set(Math.sin(a), 0, Math.cos(a))
    out.addScaledVector(axis, -out.dot(axis)).normalize().applyAxisAngle(axis, twist)
    across.crossVectors(axis, out)
    for (let j = 0; j <= sides; j++) {
      const phi = (TAU * j) / sides,
        c = Math.cos(phi),
        s = Math.sin(phi)
      p.copy(centre)
        .addScaledVector(out, c * depth)
        .addScaledVector(across, s * width)
      normal
        .copy(out)
        .multiplyScalar(c / depth)
        .addScaledVector(across, s / width)
        .normalize()
      // Inner faces and the tight edges between rods receive less skylight.
      tint.copy(dye).multiplyScalar(shade * (0.57 + 0.43 * Math.max(0, c)))
      const k = batch.vertex(p, normal, item.u + (tiles * run) / length, item.t + j / sides, tint)
      if (i && j) batch.quad(k - sides - 2, k - sides - 1, k, k - 1)
    }
  }
  if (!closed) {
    const last = start + end * (sides + 1)
    for (let k = 1; k < sides - 1; k++) {
      batch.face(start, start + k + 1, start + k)
      batch.face(last, last + k, last + k + 1)
    }
  }
}

function weave(seed: number, high: boolean) {
  const R = random(seed + 6187),
    jitter = () => 2 * R() - 1
  const angle0 = R() * TAU
  const posts = Array.from({ length: stakes }, () => ({
    offset: 0.058 * jitter(),
    lean: 0.165 * jitter(),
    curve: 0.062 * jitter(),
    phase: 0,
    thickness: 0,
  }))
  function azimuth(k: number, y: number) {
    const i = Math.floor(k),
      t = k - i
    const dx = (post: (typeof posts)[number]) =>
      post.offset + post.lean * (y / H - 0.5) + post.curve * Math.sin((Math.PI * y) / H)
    return angle0 + (TAU / stakes) * (k + (1 - t) * dx(posts[i % stakes]) + t * dx(posts[(i + 1) % stakes]))
  }
  function radius(a: number, y: number) {
    const f = (y - rim) / (H - 2 * rim)
    // The base flares onto the floor. Above the bend the uprights
    // draw together before easing back out at the rolled opening.
    const profile =
      0.301 +
      0.073 * (1 - f) ** 2.23 +
      0.01 * f ** 8 +
      0.006 * Math.sin(2 * Math.PI * f) * Math.sin(Math.PI * f)
    return (
      profile +
      0.0033 * Math.sin(2 * a + 0.47 + f * 0.61) +
      0.0023 * Math.sin(3 * a + f * 1.8) +
      0.00123 * Math.sin(7 * a - 3 * f)
    )
  }
  function wovenPoint(a: number, y: number, r: number) {
    // Apply the same low-frequency waves to the stakes, reeds and lip.
    // Keep the floor ring level where the load has settled.
    const f = Math.min(1, Math.max(0, (y - rim) / (H - 2 * rim)))
    const wave =
      0.0026 * Math.sin(3 * a + 0.38) + 0.00149 * Math.sin(7 * a + 0.82) + 0.00077 * Math.sin(11 * a - 0.25)
    return point(a, y + wave * f * f + 0.00167 * Math.sin(4 * a + 3 * f) * Math.sin(Math.PI * f), r)
  }
  const weft = new Batch(),
    postsBatch = new Batch(),
    braid = new Batch(),
    fuzz = new Batch()
  const roots: CaneStation[][] = []
  const tint = (b: number, w: number) => new T.Color(b, b * (0.88 + w), b * (0.76 + 1.55 * w))
  function strand(
    part: Batch,
    n: number,
    sides: number,
    dye: T.Color,
    station: (f: number) => Omit<CaneStation, 'u' | 't'>,
    closed = true,
  ) {
    const u = R(),
      t = R(),
      path = []
    for (let i = 0; i <= n; i++) path.push({ ...station(i / n), u, t })
    if (closed) path[n] = path[0]
    cane(part, path, sides, dye, closed)
    if (part !== postsBatch) roots.push(path)
  }

  // Each support consists of a thicker stake backed by a thin splint. Both
  // follow the small, irregular shifts in the crossing angles of the weft.
  for (let k = 0; k < stakes; k++) {
    const phase = R() * TAU
    for (const side of [1, -1]) {
      const main = side === 1,
        thickness = (main ? 0.00368 : 0.00263) * (1 + 0.06 * jitter())
      if (main) Object.assign(posts[k], { phase, thickness })
      strand(
        postsBatch,
        rows * (high ? 3 : 2),
        main ? (high ? 7 : 5) : high ? 5 : 4,
        tint(0.57 + 0.37 * R(), 0.18 * R()),
        (f) => {
          const y = rim + f * (H - 2 * rim),
            a = azimuth(k, y) + (main ? 0.0056 : -0.0104)
          const r = radius(a, y) + (main ? 0 : -0.00022) + 0.00032 * Math.sin(f * 19 + phase)
          const shade = 0.76 - 0.21 * Math.cos(Math.PI * (k + (rows * (y - 0.021)) / (H - 0.042) - 0.5))
          return {
            a,
            p: wovenPoint(a, y, r),
            width: 1.07 * thickness,
            depth: thickness,
            shade,
            twist: 0.14 * Math.sin(f * 22 + phase),
          }
        },
        false,
      )
    }
  }

  // A broad split cane and a finer round reed travel as one course. At each
  // successive stake, and again on the next row, their over/under order flips.
  for (let j = 0; j < rows; j++) {
    const y0 = 0.021 + ((H - 0.042) * (j + 0.5)) / rows
    const phase = j * 0.86 + angle0,
      wide = 0.00419 + 0.0006 * jitter(),
      fine = 0.00218 + 0.00034 * jitter()
    const warm = 0.2 * R(),
      b = 0.52 + 0.48 * R()
    for (const main of [true, false]) {
      const dy = main ? -fine - 0.00022 : wide + 0.00022
      const depth = main ? 0.00278 : fine * 0.88
      strand(
        weft,
        stakes * (high ? 4 : 2),
        main ? (high ? 7 : 5) : high ? 6 : 4,
        tint(main ? b : Math.min(0.99, b + 0.07 * jitter()), warm),
        (f) => {
          const k = f * stakes,
            t = TAU * f
          const y =
            y0 +
            dy +
            0.00157 * Math.sin(5 * t + phase) +
            0.00128 * Math.sin(11 * t - phase) +
            0.00071 * Math.sin(17 * t + phase * 2) +
            0.00049 * Math.sin(9 * t + phase + dy * 212)
          const a = azimuth(k, y),
            pass = Math.cos(Math.PI * (k + j))
          const q = 1.055 + 0.089 * Math.sin(9 * t + phase) + 0.05 * Math.sin(19 * t - phase)
          // Follow the local stake, leaving a little compression where the
          // broad reed lies flat against the rounded stem under tension.
          const post = posts[Math.round(k) % stakes]
          const centre = 0.00032 * Math.sin(((y - rim) / (H - 2 * rim)) * 19 + post.phase)
          const gap = post.thickness + q * depth - (high ? 0.00086 : 0.00111)
          const r =
            radius(a, y) +
            pass * gap +
            pass * pass * centre +
            0.00039 * (1 - pass * pass) * Math.sin(7 * t + phase * 1.5)
          return {
            a,
            p: wovenPoint(a, y, r),
            depth: q * depth,
            width: q * (main ? wide : fine),
            shade: (0.95 + 0.075 * Math.sin(6 * t + phase)) * (1 - 0.43 * Math.max(0, -pass) ** 3),
            twist:
              -0.065 -
              0.48 * (1 - y / H) ** 2 +
              0.18 * Math.sin(15 * t - phase) +
              0.095 * Math.sin(5 * t + j),
          }
        },
      )
    }
  }

  // Three offset figure-eight paths form an actual plait. As two strands
  // cross in elevation one lies behind the other in depth.
  for (const bottom of [true, false]) {
    const centre = bottom ? rim : H - rim
    for (let k = 0; k < 3; k++) {
      strand(braid, 16 * (high ? 24 : 12), high ? 8 : 6, tint(0.72 + 0.22 * R(), 0.19 * R()), (f) => {
        const a = angle0 + TAU * f
        const phase = TAU * (16 * f + k / 3),
          x = Math.sin(2 * phase) * (bottom ? 1 : -1)
        const y = centre + 0.00778 * Math.sin(phase)
        const r = radius(a, centre) + 0.00525 * x
        return { a, p: wovenPoint(a, y, r), width: 0.00456, depth: 0.00444, shade: 0.86 + 0.12 * x, twist: 0 }
      })
    }
  }
  for (let i = 1; i < braid.p.length; i += 3) {
    const y = braid.p[i]
    braid.p[i] = y < 0.00051 ? 0 : y
  }

  // Short lifted fibres follow their parent strand. Their base begins just
  // under its surface. Reserve the first/last centimetre for the clean lip.
  const fibreCount = high ? 320 : 104
  for (let k = 0; k < fibreCount; k++) {
    const path = roots[Math.floor(R() * roots.length)]
    const i = 1 + Math.floor(R() * (path.length - 2)),
      { p, a, depth } = path[i]
    if (p.y < 0.015 || p.y > H - 0.015) {
      k--
      continue
    }
    const tangent = v()
      .subVectors(path[i + 1].p, path[i - 1].p)
      .normalize()
    const outward = v(Math.sin(a), 0, Math.cos(a))
    outward.addScaledVector(tangent, -outward.dot(tangent)).normalize()
    outward.applyAxisAngle(tangent, 1.18 * jitter())
    const length = (R() < 0.5 ? 1 : -1) * (0.0035 + 0.017 * R())
    const lift = 0.00077 + 0.00284 * R(),
      h = jitter() * 0.0021
    const line = [0, 0.36, 0.73, 1].map((t) =>
      p
        .clone()
        .addScaledVector(tangent, t * length)
        .addScaledVector(outward, depth * (0.76 + 0.26 * t) + lift * Math.sin(2.16 * t))
        .add(v(0, h * t * t, 0)),
    )
    const r = 0.0001 + 0.00018 * R()
    fuzz.cord(line, (t) => r * (1 - 0.84 * t), 3, 0.64 + 0.36 * R())
  }
  return { weft, postsBatch, braid, fuzz, fibreCount }
}

// Recess the dark liner and tree stand. The open side gaps reveal a shadowed
// cavity several centimetres behind the rods, including at oblique angles.
function support(seed: number) {
  const R = random(seed + 478)
  const geo = new T.CylinderGeometry(1, 1, 1, 64, 5)
  const heights = [0.0004, 0.04, 0.119, 0.19, 0.224, 0.254]
  const radii = [0.318, 0.311, 0.278, 0.267, 0.25, 0.222]
  const p = geo.attributes.position,
    c = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      a = Math.atan2(x, z)
    const ring = Math.round((0.5 + y) * 5),
      r = Math.hypot(x, z)
    const lift = 0.009 * Math.sin(a * 5 + y) + 0.005 * Math.sin(a * 12 - y * 4)
    const scale = radii[ring] * (1 + 0.012 * Math.sin(13 * a + y * 3) + 0.012 * Math.sin(6 * a - y * 9))
    const h = r < 0.001 ? (y > 0 ? 0.235 : 0.0004) : heights[ring] + lift * (ring / 5) ** 2
    p.setXYZ(i, x * scale, h, z * scale)
    const value = 0.64 + 0.19 * R() + 0.11 * Math.sin(22 * a)
    c.push(value, value, value)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(c, 3))
  geo.computeVertexNormals()
  return new T.Mesh(
    geo,
    new T.MeshStandardMaterial({
      name: 'Recessed stand',
      color: 0x362417,
      vertexColors: true,
      roughness: 1,
    }),
  )
}

export function buildCrate({ seed = 20261225, quality = 'high' } = {}) {
  const high = quality === 'high'
  const group = new T.Group()
  group.name = 'Abies · Woven rattan collar'
  const { weft, postsBatch, braid, fuzz, fibreCount } = weave(seed, high)
  const cane = caneSurface(seed, high)
  weft.mesh('abies-crate-wicker', cane, group)
  postsBatch.mesh('abies-crate-stakes', cane, group)
  braid.mesh('abies-crate-braid', cane, group)
  const hairs = fuzz.mesh(
    'abies-crate-fibre',
    new T.MeshStandardMaterial({
      name: 'Loose rattan fibre',
      color: 0xf1cc8d,
      roughness: 0.93,
    }),
    group,
  )
  hairs.castShadow = false
  const liner = support(seed)
  liner.name = 'abies-crate-support'
  liner.castShadow = liner.receiveShadow = true
  group.add(liner)
  for (const mesh of group.children) mesh.userData.rigid = true
  const metrics = { stakes, rows, braids: 2, fibres: fibreCount }
  group.userData = metrics
  return { group, center: v(0, H / 2, 0), studs: 0, ...metrics }
}
