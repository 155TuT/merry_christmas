import type { Vector3 } from 'three'
import { type Batch, type Grid, TAU, V, noise, smooth, randomStream } from './geometry.ts'
import { Finish as F } from './materials.ts'

export const Rail = { CEDAR: 13, SNOW: 14, HEMP: 15 }
const TAR = 0x5a4431,
  OAK = 0xbf9c74,
  BOLT = 0xa39379,
  IRON = 0x6e6355

// A plane on each chamfer catches a sliver of light along the weathered edges.
// Derive the UVs from the cross section and the length, even on the knees.
function timber(
  b: Batch,
  a: Vector3,
  end: Vector3,
  width: number,
  height: number,
  color: number,
  dye: number,
  bevel = 0.012,
) {
  const axis = end.clone().sub(a).normalize()
  const across = Math.abs(axis.y) > 0.998 ? V(1, 0, 0) : V(axis.z, 0, -axis.x).normalize()
  const up = axis.clone().cross(across)
  const point = (p: Vector3, u: number, v: number) =>
    p.clone().addScaledVector(across, u).addScaledVector(up, v)
  const w = width / 2,
    h = height / 2,
    r = bevel
  const section: [number, number][] = [
    [-w + r, -h],
    [w - r, -h],
    [w, -h + r],
    [w, h - r],
    [w - r, h],
    [-w + r, h],
    [-w, h - r],
    [-w, -h + r],
  ]
  const s = section.map((uv) => point(a, ...uv)),
    e = section.map((uv) => point(end, ...uv))
  for (let i = 0; i < 8; i++) {
    const k = (i + 1) % 8
    const edge = i % 2 === 1
    b.quad(s[i], s[k], e[k], e[i], color, Rail.CEDAR, dye * (edge ? 1.23 : 1), a.x + a.z + i * 0.736)
  }
  for (const [p, ring] of [
    [a, s.slice().reverse()],
    [end, e],
  ] as const) {
    const first = b.finishes.length
    for (const v of ring) {
      const d = v.clone().sub(p)
      b.vertex(v, color, Rail.CEDAR, d.dot(across), d.dot(up), dye * 0.69)
    }
    for (let i = 1; i < 7; i++) b.indices.push(first, first + i, first + i + 1)
  }
}

// The cap is cut back to the beam where the coating has slid off.
// Crossing the top plane is intentional. The exposed boundary then has
// sub-cell precision without a floating ribbon or a row of square ends.
function snow(
  b: Batch,
  grids: Grid[],
  a: Vector3,
  end: Vector3,
  width: number,
  thickness: number,
  key: number,
) {
  const axis = end.clone().sub(a)
  const across = V(-axis.z, 0, axis.x).normalize()
  const rows = Math.max(8, Math.ceil((axis.length() * 17) / 4) * 4)
  const cap = axis.length() < 0.25
  const distance = axis.length()
  grids.push(
    b.grid(8, rows, (u, v) => {
      const along = v * distance
      const x = (u - 0.5) * width
      const point = a.clone().addScaledVector(across, x).addScaledVector(axis, v)
      const tuft = noise(point.x * 12.5 + key, point.z * 11.7)
      const bed = noise(key * 9.7, along * 2.46)
      const edge = smooth((Math.min(u, 1 - u) + 0.055 * (tuft - 0.5)) / (cap ? 0.34 : 0.31))
      const toe = smooth(Math.min(along, distance - along) / (cap ? 0.056 : 0.067))
      const mound = cap ? 0.69 + 0.39 * tuft + 0.21 * u - 0.13 * v : 0.035 + 0.96 * bed + 0.41 * tuft
      const scour = cap ? 1 : smooth((bed - 0.113) / 0.28)
      const high = edge * toe * scour
      const depth = -0.018 + (thickness * mound + 0.018) * high
      point.y += depth
      b.vertex(point, 0xdfe9ee, Rail.SNOW, x, along, 0.81 + 0.23 * tuft)
    }),
  )
}

function bolt(b: Batch, face: Vector3, direction: Vector3, scale = 1) {
  const at = (d: number) => face.clone().addScaledVector(direction, d * scale)
  b.rod(at(-0.006), at(0.005), 0.028 * scale, IRON, F.IRON, 0.76, 9)
  b.rod(at(0.004), at(0.015), 0.017 * scale, BOLT, F.IRON, 1.13, 6)
  b.rod(at(0.014), at(0.02), 0.009 * scale, IRON, F.IRON, 0.66, 6)
}

function hangingLine(b: Batch, post: Vector3) {
  // One climbing turn followed by four loops slung over a through-bolted
  // hook on the near face. Their apices rest on the metal, not in air.
  const x = post.x,
    y = 2.965,
    z = post.z
  b.box(x, y - 0.017, z + 0.091, 0.073, 0.179, 0.014, IRON, F.IRON, 0.86)
  for (const d of [0.048, -0.083]) bolt(b, V(x, y + d, z + 0.097), V(0, 0, 1), 0.63)
  b.rod(V(x, y, z + 0.094), V(x, y, z + 0.228), 0.015, BOLT, F.IRON)
  b.rod(V(x, y - 0.004, z + 0.222), V(x, y + 0.063, z + 0.238), 0.015, BOLT, F.IRON)
  const turns = 4.15,
    radius = 0.012
  const center = (t: number) => {
    const a = (t * turns - 0.075) * TAU
    const hang = (1 - Math.cos(a)) * 0.5
    const r = 0.142 + 0.012 * Math.sin(a * 0.28)
    const drop = 0.5 + 0.024 * Math.cos(a * 0.31) + 0.021 * t
    return V(
      x + Math.sin(a) * r * (0.62 + 0.77 * hang),
      y + 0.026 - drop * hang,
      z + 0.111 + 0.106 * t + 0.012 * hang * Math.cos(a),
    )
  }
  b.grid(7, 150, (s, t) => {
    const axis = center(t + 0.0001)
      .sub(center(t - 0.0001))
      .normalize()
    const n = V(axis.y, -axis.x, 0).normalize()
    const m = axis.clone().cross(n)
    const p = center(t)
      .addScaledVector(n, Math.cos(TAU * s) * radius)
      .addScaledVector(m, Math.sin(TAU * s) * radius)
    b.vertex(p, 0xc69b62, Rail.HEMP, s, t * turns * 1.27, 0.8 + 0.05 * Math.cos(t * TAU))
  })
}

export function makeRailing(b: Batch) {
  const rng = randomStream(48137)
  const grids: Grid[] = [],
    posts = [
      V(6.36, 0, -9.42),
      V(6.36, 0, -12.25),
      V(6.36, 0, -15.2),
      V(3.29, 0, -15.2),
      V(0.08, 0, -15.2),
      V(-3.32, 0, -15.2),
    ]
  posts.forEach((p, i) => {
    const h = 3.391 + rng() * 0.042
    timber(b, p.clone().setY(-1.24), p.clone().setY(h), 0.175, 0.176, OAK, 0.78 + 0.12 * rng(), 0.014)
    snow(b, grids, V(p.x, h, p.z - 0.084), V(p.x, h, p.z + 0.084), 0.169, 0.051 + 0.026 * rng(), i)
    // Galvanized wear band around the end grain and the tie to the girder.
    for (const [height, width] of [
      [h - 0.1, 0.044],
      [1.748, 0.076],
    ]) {
      b.box(p.x, height, p.z, 0.184, width, 0.185, IRON, F.IRON, 0.62 + rng() * 0.25)
    }
    for (const dir of [V(1, 0, 0), V(0, 0, 1)]) {
      bolt(b, p.clone().setY(1.748).addScaledVector(dir, 0.092), dir, 1.15)
    }
    if (!i) return
    const q = posts[i - 1]
    const axis = p.clone().sub(q).normalize(),
      outside = i <= 2 ? V(1, 0, 0) : V(0, 0, -1)
    // Face-lapped rails leave the full piling intact. Both members of
    // each pair have independent grain and an iron nut on either side.
    for (const upper of [true, false]) {
      const y = upper ? 3.219 : 2.584,
        w = upper ? 0.103 : 0.082,
        d = upper ? 0.148 : 0.118
      const offset = 0.084 + w * 0.5
      const begin = q.clone().setY(y).addScaledVector(outside, offset)
      const end = p.clone().setY(y).addScaledVector(outside, offset)
      if (i === 1 || i === 3) begin.addScaledVector(axis, -0.086)
      else begin.addScaledVector(axis, 0.003)
      if (i === 2 || i === 5) end.addScaledVector(axis, 0.086)
      else end.addScaledVector(axis, -0.003)
      timber(b, begin, end, w, d, OAK, 0.83 + 0.24 * rng(), upper ? 0.014 : 0.01)
      for (const [v, sign] of [
        [q, 1],
        [p, -1],
      ] as const) {
        const mark = v
          .clone()
          .setY(y)
          .addScaledVector(axis, sign * 0.045)
        bolt(b, mark.clone().addScaledVector(outside, 0.084 + w), outside, upper ? 1 : 0.84)
        bolt(b, mark.clone().addScaledVector(outside, -0.0875), outside.clone().negate(), 0.81)
      }
      snow(
        b,
        grids,
        begin.clone().setY(y + d / 2),
        end.clone().setY(y + d / 2),
        w * 0.935,
        upper ? 0.065 : 0.039,
        rng() * 23,
      )
    }
    // Piling braces under the deck and short knees supporting the top rail.
    const low = p.clone().lerp(q, 0.015).setY(0.06)
    const high = p.clone().lerp(q, 0.772).setY(1.741)
    timber(b, low, high, 0.119, 0.153, TAR, 0.81)
    if (i !== 4) {
      const foot = p.clone().setY(2.705).addScaledVector(axis, -0.064)
      const crown = foot.clone().addScaledVector(axis, -0.43).setY(3.155)
      foot.addScaledVector(outside, 0.093)
      crown.addScaledVector(outside, 0.093)
      timber(b, foot, crown, 0.082, 0.095, OAK, 0.72, 0.007)
      bolt(b, foot.clone().lerp(crown, 0.088).addScaledVector(outside, 0.041), outside, 0.7)
    }
  })
  hangingLine(b, posts[0])
  return grids
}
