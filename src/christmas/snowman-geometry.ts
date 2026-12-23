import * as T from 'three'
import { Batch, TAU, V } from '../harbour/geometry.ts'
import { field, randomSource, smooth } from '../field.ts'
import { snowRadius, smileDepth } from './snowman-form.ts'

const { max, cos, sin, abs, hypot, PI } = Math
const rough = field(772),
  lint = field(967),
  gauss = (x: number) => Math.exp(-x * x)
export const S = {
  snow: 0,
  eye: 1,
  carrot: 2,
  felt: 3,
  fleece: 4,
  wood: 5,
  tuft: 6,
  cut: 7,
  puff: 8,
  fibre: 9,
}
class FeltBatch extends Batch {
  readonly fibres: [vertex: number, normal: T.Vector3][] = []
}

const eyes = [
  [-0.372, 1.52, 0.029, 0.032],
  [0.344, 1.526, 0.031, 0.029],
]

// A row of identical indices at a seam would give two conflicting normals.
// These surfaces instead share the final azimuth with the first vertex.
function rings(
  b: Batch,
  n: number,
  m: number,
  point: (angle: number, fraction: number, row: number) => void,
  loop = false,
) {
  const first = b.finishes.length
  for (let j = 0; j < (loop ? m : m + 1); j++)
    for (let i = 0; i < n; i++) {
      const a = first + j * n + i,
        right = first + j * n + ((i + 1) % n)
      point((TAU * i) / n - PI, j / m, j)
      if (j === m) continue
      const step = loop && j === m - 1 ? -(m - 1) * n : n
      b.indices.push(a, right, right + step, a, right + step, a + step)
    }
  return first
}

function bandY(a: number) {
  return 1.627 - 0.023 * sin(a) + 0.011 * cos(a) + 0.003 * sin(5 * a) + 0.0021 * cos(7 * a + 0.26)
}
function bandR(a: number) {
  return snowRadius(bandY(a) - 0.044, a) + 0.002
}

function body(b: Batch) {
  // Extra support rings at the two packed seams and around the face.
  const rows = [-0.021]
  for (const [end, n] of [
    [0.703, 42],
    [0.785, 11],
    [1.227, 36],
    [1.337, 14],
    [1.56, 48],
    [1.686, 12],
  ]) {
    const start = rows[rows.length - 1]
    for (let j = 1; j <= n; j++) rows.push(start + ((end - start) * j) / n)
  }
  rings(b, 128, rows.length - 1, (t, _, j) => {
    const a = t - 0.46 * sin(t),
      y = rows[j],
      groove = smileDepth(y, a)
    const r = snowRadius(y, a) - groove
    // Moderately compacted, cleaner above the lower roll. Only colour and
    // occlusion are baked here. All illumination is evaluated at draw time.
    let occlusion =
      (0.19 + 0.81 * smooth(-0.006, 0.186, y)) *
      (1 - 0.54 * gauss((y - 0.762) / 0.041)) *
      (1 - 0.51 * gauss((y - 1.283) / 0.074))
    if (y > 0.8 && y < 1.19) {
      const elbow = gauss((abs(a) - 1.69) / 0.14) * gauss((y - 0.991 - 0.045 * sin(a)) / 0.052)
      occlusion *= 1 - 0.71 * elbow
    }
    if (y > 1.3) {
      const under = bandY(a) - 0.052 - y
      occlusion *= 0.47 + 0.53 * smooth(-0.013, 0.08, under)
      for (const [angle, h, w, d] of eyes) {
        const q = hypot(((a - angle) * 0.277) / w, (y - h) / d)
        occlusion *= 1 - 0.69 * gauss(q * 0.89)
      }
      const nose = hypot(a * 0.283, y - 1.47)
      occlusion *= 1 - 0.77 * gauss(nose / 0.051)
    }
    const p = V(sin(a) * r, y, cos(a) * r)
    b.vertex(p, 0xf6faff, S.snow, groove / 0.008, y, occlusion)
  })
}

function pebbles(b: Batch) {
  for (const [angle, h, w, d] of eyes) {
    const s = sin(angle),
      c = cos(angle),
      r = snowRadius(h, angle)
    const centre = V(r * s, h, r * c)
    const f = V(s, 0.165, c).normalize(),
      x = V(c, 0, -s)
    const up = f.clone().cross(x)
    rings(b, 22, 13, (a, v) => {
      const t = (v - 0.5) * 3.096,
        bump = 1 + 0.181 * rough(2 * cos(a) - h, 3 * v + sin(a))
      const x1 = w * bump * cos(t) * sin(a),
        z = 0.017 * bump * cos(t) * cos(a)
      const y = d * (sin(t) + 0.157 * cos(t) * sin(a))
      const p = centre
        .clone()
        .addScaledVector(x, x1)
        .addScaledVector(up, y)
        .addScaledVector(f, z - 0.003)
      b.vertex(p, angle > 0 ? 0x383938 : 0x34312d, S.eye, x1, y, 0.77 + 0.22 * cos(a))
    })
  }
}

function carrot(b: Batch) {
  // The thick cut end is pressed into the face. Cant it slightly upward
  // so the charcoal smile is visible from the higher bank.
  const z = snowRadius(1.47, 0) - 0.023,
    sides = 27
  const base = rings(b, sides, 39, (a, t) => {
    const radius = 0.0024 + 0.042 * (1 - t) ** 0.783
    const rind =
      1 +
      0.034 * sin(5 * a + 1.5 * t) +
      0.042 * rough(t * 34, 2 * sin(a)) -
      0.016 * sin(43 * t + 0.36 * sin(a))
    const x = -0.046 * t - 0.024 * t * t + 0.003 * sin(t * 6.35)
    const y = 1.471 + 0.049 * t - 0.009 * t * t + 0.002 * sin(PI * t)
    const p = V(
      x + radius * rind * cos(a),
      y + radius * 0.927 * rind * sin(a),
      z + 0.216 * t + 0.324 * radius * cos(a) - 0.098 * radius * sin(a),
    )
    const crust = 0.91 + 0.15 * t + 0.074 * lint(7 * cos(a) + 2 * t, 22 * t + sin(a))
    b.vertex(p, 0xff821b, S.carrot, a, t, crust * (0.54 + 0.46 * smooth(0.048, 0.193, t)))
  })
  const first = base + 39 * sides
  for (let j = 1; j < sides - 1; j++) b.indices.push(first, first + j, first + j + 1)
}

function fleece(b: FeltBatch, rng: () => number, p: T.Vector3, n: T.Vector3, ao: number, finish = S.tuft) {
  // Small tapered tufts lie across one another. The roots are embedded,
  // with a slight bias downwards. Side faces give the rim a real contour.
  const side = V(n.z, 0, -n.x).normalize(),
    up = n.clone().cross(side)
  const a = TAU * rng(),
    tangent = side.clone().multiplyScalar(cos(a)).addScaledVector(up, sin(a))
  const lean = n.clone().cross(tangent)
  const h = 0.0022 + rng() ** 1.7 * 0.0074
  const end = p
    .clone()
    .addScaledVector(n, h)
    .addScaledVector(lean, 0.004 * rng())
  end.y -= 0.002
  const root = p.clone().addScaledVector(n, -0.0025)
  const r = 0.0009 + 0.00135 * rng()
  const k = b.finishes.length,
    c = 0xfdf5e9,
    t = 0.76 + 0.22 * rng()
  const s = root.clone().addScaledVector(tangent, -r)
  b.vertex(s, c, finish, 0, 0, t * ao)
  b.vertex(root.clone().addScaledVector(tangent, r), c, finish, 1, 0, t * ao)
  b.vertex(end, c, finish, 0.5, 1, 1.2 * ao)
  b.indices.push(k, k + 1, k + 2, k, k + 2, k + 1)
  // Opposite faces share the same fibre normal, inherited from the nap.
  // Computing it from opposite triangle orders would cancel to zero.
  b.fibres.push([k, n])
}

function trim(b: FeltBatch, rng: () => number) {
  function point(a: number, q: number, tuft = false) {
    const h = bandY(a),
      r = bandR(a)
    const v = sin(q),
      u = cos(q)
    const nap =
      0.0037 * lint(9.1 * sin(a), 12 * cos(a) + 4.8 * v) + 0.0024 * rough(47 * sin(a), 37 * cos(a) + 7 * v)
    const rad = r + (0.048 + nap) * u - 0.012 * v - 0.009
    const p = V(rad * sin(a), h + (0.053 + nap) * v, rad * cos(a))
    const n = V(sin(a) * u, v, cos(a) * u)
    const ao = (0.88 + 0.12 * u) * (0.927 + 0.086 * v) * (0.97 + 0.055 * lint(15 * u + 3 * v, sin(a) * 31))
    if (tuft) fleece(b, rng, p, n, ao)
    else b.vertex(p, 0xfff3e5, S.fleece, a, q, ao)
  }
  rings(b, 164, 19, (a, v) => point(a, TAU * v), true)
  for (let i = 0; i < 2024; i++) point(rng() * TAU, (rng() - 0.5) * 4.16, true)
}

const pom = V(0.379, 1.639, 0.046)
function pompom(b: FeltBatch, rng: () => number) {
  function point(a: number, q: number, tuft = false) {
    const n = V(sin(a) * cos(q), sin(q), cos(a) * cos(q))
    const r =
      0.08 + 0.006 * rough(4 * n.z - 3 * n.x, 5 * n.y + 2 * n.x) + 0.005 * lint(n.z * 12, n.x * 11 - 7 * n.y)
    const p = pom.clone().addScaledVector(n, r)
    const ao = 0.86 + 0.15 * rng() - 0.22 * max(0, n.y - n.x * 0.73)
    if (tuft) fleece(b, rng, p, n, ao, S.fibre)
    else b.vertex(p, 0xfff6e9, S.puff, a, q, ao)
  }
  const m = 28,
    n = 44
  const first = rings(b, n, m, (a, t) => point(a, (t - 0.5) * 3.095))
  for (let i = 1; i < n - 1; i++) {
    const last = first + n * m
    b.indices.push(first, first + i + 1, first + i, last, last + i, last + i + 1)
  }
  for (let j = 0; j < 1060; j++) point(rng() * TAU, Math.asin(2 * rng() - 1), true)
}

function cap(b: Batch) {
  // Guide each cross-section through the fold. The compressed inside
  // radius remains smaller than the bend radius in the folded tip.
  const sections = [
    [0, 1.621, 0, 0.246, -0.051],
    [0.013, 1.709, -0.003, 0.219, -0.156],
    [0.049, 1.791, -0.006, 0.171, -0.368],
    [0.127, 1.85, -0.009, 0.127, -0.836],
    [0.212, 1.867, -0.004, 0.093, -1.433],
    [0.292, 1.839, 0.006, 0.073, -2.078],
    [0.346, 1.788, 0.025, 0.051, -2.65],
    [0.369, 1.735, 0.039, 0.034, -2.893],
    [0.38, 1.695, 0.046, 0.02, -3.024],
  ]
  const centre = new T.CatmullRomCurve3(sections.map(([x, y, z]) => V(x, y, z)))
  const sizes = new T.CatmullRomCurve3(sections.map(([, , , r, a], i) => V(r, a, i)))
  rings(b, 116, 42, (a, s) => {
    const q = centre.getPoint(s),
      t = sizes.getPoint(s)
    const u = sin(a),
      v = cos(a),
      c = cos(t.y),
      d = sin(t.y)
    const seam = 0.0035 * gauss((a + 0.83 - 0.31 * s) / 0.019)
    const f =
      sin(9 * a + 2.7 * s + 1.02 * cos(6 * a - 2 * s)) + 0.44 * sin(15 * a - 4.8 * s + 0.8 * cos(a * 6))
    const pinch = 0.047 * Math.exp(-(((s - 0.25 - 0.094 * sin(4 * a)) / 0.059) ** 2))
    const ripple = 0.006 * sin(s * 41 + u * 4 + v * 1.5) * sin(a * 4 + s)
    const radial = t.x * (1 + 0.058 * f - 0.043 * sin(a * 5 + s * 4) - pinch) + seam + ripple
    const x = radial * u
    const hem = 1 - smooth(0.012, 0.19, s)
    q.x += c * x
    q.y += d * x + (bandY(a) - 1.628) * hem
    q.z += (radial + 0.011) * v
    // The crown is stretched over the top of the head. Clip only the
    // inward creases which would otherwise emerge below the fold.
    if (s < 0.243) {
      const theta = Math.atan2(q.x, q.z),
        r = Math.hypot(q.x, q.z)
      const minRadius = snowRadius(q.y, theta) + 0.01
      const delta = max(0, minRadius - r) * smooth(0.006, 0.036, q.y - bandY(theta))
      q.x *= 1 + delta / r
      q.z *= 1 + delta / r
    }
    const occlusion =
      (0.785 + 0.11 * f + 0.119 * smooth(0.073, 0.242, s)) *
      (0.61 + 0.39 * smooth(0.043, 0.112, q.distanceTo(pom)))
    b.vertex(q, 0xd31128, S.felt, a, s, occlusion)
  })
}

function twig(b: Batch, points: T.Vector3[], r: number) {
  const sides = 8
  const curve = new T.CatmullRomCurve3(points)
  const ringsCount = (points.length - 1) * 5
  const u = V(0, 0, 1),
    v = V(),
    p = V(),
    t = V()
  const base = rings(b, sides, ringsCount, (a, s) => {
    if (a === -PI) {
      curve.getPoint(s, p)
      curve.getTangent(s, t)
      v.crossVectors(t, u).normalize()
      u.crossVectors(v, t).normalize()
    }
    const d = r * (1 - 0.64 * s) * (1 + 0.15 * rough(s * 21, cos(a) * 3) + 0.09 * gauss((s - 0.62) / 0.08))
    const q = p
      .clone()
      .addScaledVector(u, d * cos(a))
      .addScaledVector(v, d * sin(a))
    const frost = smooth(0.64, 0.91, (q.y - p.y) / d) * smooth(0.31, 0.55, 0.5 + 0.5 * lint(s * 9, a * 0.52))
    const ao = (0.59 + 0.41 * smooth(0, 0.15, s)) * (0.76 + 0.27 * lint(q.x * 27, q.y * 83))
    b.vertex(q, frost > 0.31 ? 0xc4c6c5 : 0x674029, S.wood, s, d, ao)
  })
  const k = base + ringsCount * sides
  for (let i = 1; i < sides - 1; i++) {
    const j = b.finishes.length
    for (const n of [k, k + i, k + i + 1]) {
      b.vertex(V().fromArray(b.positions, 3 * n), 0xad875d, S.cut, 0, 0)
    }
    b.indices.push(j, j + 1, j + 2)
  }
}

function arms(b: Batch) {
  // The thick ends are wedged into the sides of the middle snowball.
  // Each fork starts at a knot on the parent branch.
  const wrist = V(-0.709, 1.113, 0.005),
    elbow = V(-0.484, 0.982, -0.027)
  twig(
    b,
    [
      V(-0.273, 0.919, -0.093),
      V(-0.378, 0.954, -0.049),
      elbow,
      V(-0.627, 1.077, -0.019),
      wrist,
      V(-0.817, 1.171, 0.027),
    ],
    0.024,
  )
  twig(b, [elbow, V(-0.532, 1.078, -0.034), V(-0.514, 1.13, -0.056)], 0.01)
  twig(b, [wrist, V(-0.731, 1.184, 0.002), V(-0.764, 1.244, -0.031)], 0.013)
  twig(b, [wrist, V(-0.755, 1.106, 0.045), V(-0.803, 1.086, 0.052)], 0.009)
  const fork = V(0.647, 1.181, -0.016),
    knot = V(0.553, 1.111, -0.041)
  twig(
    b,
    [
      V(0.282, 1.001, -0.083),
      V(0.414, 1.049, -0.064),
      V(0.486, 1.057, -0.06),
      knot,
      fork,
      V(0.723, 1.194, 0.025),
      V(0.834, 1.229, 0.068),
    ],
    0.022,
  )
  twig(b, [fork, V(0.652, 1.226, -0.013), V(0.692, 1.311, -0.044)], 0.013)
  twig(b, [knot, V(0.61, 1.108, 0.019), V(0.687, 1.097, 0.056)], 0.01)
}

export function sculptSnowman() {
  const b = new FeltBatch(),
    sticks = new Batch(),
    rng = randomSource(4328)
  body(b)
  pebbles(b)
  carrot(b)
  trim(b, rng)
  cap(b)
  pompom(b, rng)
  arms(sticks)
  const figure = b.geometry(),
    norm = figure.attributes.normal
  for (const [k, n] of b.fibres) for (let i = k; i < k + 3; i++) norm.setXYZ(i, n.x, n.y, n.z)
  return { figure, limbs: sticks.geometry() }
}
