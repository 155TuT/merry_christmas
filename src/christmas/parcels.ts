import type { Vector3 } from 'three'
import { Batch, V, TAU } from '../harbour/geometry.ts'
import { randomSource } from '../field.ts'
import { parcelMaterial, F } from './gift-surface.ts'
import { stacks } from './site.ts'
import { type Receiver, parcelShade } from './parcel-shade.ts'

export interface Gift {
  base: number
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  yaw: number
  top: boolean
  index: number
}

const palette: [paper: number, ribbon: number, pattern: number][] = [
  [0xc81f30, 0xffc557, F.stars],
  [0x1a6b57, 0xffde85, F.linen],
  [0xf2ce94, 0xab1227, F.spruce],
  [0x295277, 0xffcd72, F.dot],
  [0xa91831, 0xfde4b2, F.plaid],
  [0xf49f31, 0x961632, F.linen],
  [0x134740, 0xd8452a, F.stars],
  [0xe1cab1, 0x156046, F.dot],
  [0x982040, 0xf5d695, F.linen],
  [0x557e89, 0xffe2b3, F.stars],
  [0xe64b32, 0xffeeaa, F.dot],
  [0x476738, 0xf8b444, F.plaid],
]
const slats = [0xa16a40, 0x9a643f, 0xc79057, 0xb48355, 0xcf965b, 0x9f7956, 0x936444, 0xb78355]

// Apply the same rigid transform to each board, tie and lid. Everything
// remains in one static buffer and normals are computed after assembly.
function place(b: Batch, x: number, y: number, z: number, yaw: number, draw: () => void) {
  const from = b.positions.length,
    c = Math.cos(yaw),
    s = Math.sin(yaw)
  draw()
  for (let j = from; j < b.positions.length; j += 3) {
    const a = b.positions[j],
      h = b.positions[j + 1],
      d = b.positions[j + 2]
    b.positions[j] = x + c * a + s * d
    b.positions[j + 1] = y + h
    b.positions[j + 2] = z - s * a + c * d
  }
}

function crate(b: Batch, w: number, h: number, d: number, rng: () => number, topmost: boolean) {
  const color = () => slats[Math.floor(rng() * slats.length)]
  const side = 0.035,
    height = h - 0.062,
    rows = Math.ceil(height / 0.137)
  // Two bearers, a close-boarded bottom and four square corner cleats.
  for (const sign of [-1, 1]) {
    b.box(sign * (w * 0.5 - 0.085), 0.016, 0, 0.094, 0.032, d - 0.02, 0x705036, F.board, 0.83)
    for (const other of [-1, 1])
      b.box(
        sign * (w * 0.5 - side - 0.029),
        0.032 + height * 0.5,
        other * (d * 0.5 - side - 0.029),
        0.057,
        height,
        0.057,
        color(),
        F.board,
        0.82,
      )
  }
  for (let j = 0; j < 4; j++)
    b.box(0, 0.045, d * ((j + 0.5) / 4 - 0.5), w - 0.02, 0.026, d / 4 - 0.01, color(), F.board, 0.62)
  for (let row = 0; row < rows; row++) {
    const y = 0.04 + (height * (row + 0.5)) / rows
    const thick = height / rows - 0.019
    for (const sign of [-1, 1]) {
      const face = sign * (d * 0.5 - side * 0.5)
      const left = sign * (w * 0.5 - side * 0.5)
      const tint = 0.83 + (0.08 * row) / rows
      b.box(0, y, face, w, thick, side, color(), F.board, tint)
      const span = d - 2 * side - 0.003,
        board = color()
      if (row !== rows - 1) b.box(left, y, 0, side, thick, span, board, F.board, tint)
      else {
        // Recessed handholds in the end boards. Leave the interior open.
        const slot = 0.211,
          gap = 0.042
        for (const s of [-1, 1]) {
          b.box(left, y, s * (span + slot) * 0.25, side, thick, (span - slot) * 0.5, board, F.board, tint)
          b.box(left, y + s * (thick + gap) * 0.25, 0, side, (thick - gap) * 0.5, slot, board, F.board, tint)
        }
      }
      for (const end of [-1, 1]) {
        const nx = end * (w * 0.5 - 0.058),
          nz = end * (d * 0.5 - 0.058)
        const peg = (p: Vector3, u: Vector3) =>
          b.rod(p, p.clone().addScaledVector(u, 0.006), 0.0083, 0x665348, F.iron, 0.91, 5)
        peg(V(nx, y, sign * d * 0.5), V(0, 0, sign))
        peg(V(sign * w * 0.5, y, nz), V(sign, 0, 0))
      }
    }
  }
  for (let j = 0; j < 5; j++) {
    const z = d * ((j + 0.5) / 5 - 0.5)
    b.box(0, h - 0.015, z, w, 0.03, d / 5 - 0.006, color(), F.board, topmost ? 0.91 : 0.67)
  }
  // A small weathered snow cap on one edge, broken between slats.
  if (topmost)
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1
      const a = rng() * 0.14 - 0.07
      b.grid(18, 5, (u, v) => {
        const x = (u - 0.5) * w * 0.68 + a,
          z = side * (d * 0.5 - 0.025 + (v - 0.5) * 0.073)
        const t = Math.max(0, Math.sin(Math.PI * u) * Math.sin(Math.PI * v))
        const y = h - 0.005 + 0.037 * t * (0.73 + 0.21 * Math.sin(u * 19) + 0.44 * rng())
        b.vertex(V(x, y, z), 0xdae6ef, F.snow, u * 0.6, v * 0.08)
      })
    }
}

function bow(
  b: Batch,
  w: number,
  h: number,
  d: number,
  k: number,
  color: number,
  finish: number,
  angle: number,
) {
  const span = Math.min(w, d) * 0.5
  const axis = V(Math.cos(angle), 0, Math.sin(angle))
  const side = V(-axis.z, 0, axis.x)
  for (const sign of [-1, 1]) {
    // A flat ribbon, pinched near the knot, rolls through space and
    // doubles back under itself. The darker inner surface reads as silk.
    b.grid(18, 4, (u, v) => {
      const a = TAU * u,
        loop = 0.5 - 0.5 * Math.cos(a),
        sx = sign * span * loop
      const width = k * (0.53 + 0.82 * loop),
        t = (v - 0.5) * width,
        twist = 0.2 + Math.sin(a - 0.41) * 0.79
      const rise = span * (0.078 + 0.272 * loop + (0.264 + 0.05 * sign) * Math.sin(a) * Math.sin(Math.PI * u))
      const p = V(0, h + 0.009 + rise + t * Math.sin(twist) + 0.003 * Math.cos(v * TAU), 0)
        .addScaledVector(axis, sx)
        .addScaledVector(side, t * Math.cos(twist) + 0.021 * sign * loop)
      b.vertex(p, color, finish, t, u * span * 2.55, 0.87 + 0.13 * Math.cos(a))
    })
    // Two loose tails, each with a forked cut and a slight lift.
    b.grid(7, 4, (u, v) => {
      const q = u * (1 - 0.17 * (1 - Math.abs(v * 2 - 1)))
      const p = V(0, h + 0.009 + 0.013 * Math.sin(q * 3.9) + 0.009 * q + 0.004 * (v - 0.5), 0)
        .addScaledVector(side, sign * span * 0.89 * q)
        .addScaledVector(axis, sign * span * 0.49 * q + (v - 0.5) * k)
      b.vertex(p, color, finish, v * k, q * span, 0.84 + 0.11 * u)
    })
  }
  b.rod(V(-k * 0.37, h + 0.026, 0), V(k * 0.37, h + 0.026, 0), k * 0.52, color, finish, 1, 8)
}

function tag(b: Batch, w: number, h: number, d: number, side: number) {
  // A loop of twine over the lip, through a reinforced eye in the tag.
  const dx = side * Math.min(0.068, w * 0.2),
    face = d * 0.5 + 0.005
  const hole = V(dx, h - 0.028, face + 0.003),
    top = V(dx * 0.78, h + 0.01, face)
  b.rod(V(0, h + 0.024, 0), top, 0.00165, 0xe1cb89, F.gold, 1, 5)
  b.rod(top, hole, 0.00165, 0xe1cb89, F.gold, 1, 5)
  const theta = side * 0.26,
    c = Math.cos(theta),
    s = Math.sin(theta)
  const card = (x: number, y: number) =>
    V(dx + c * x - s * y, h + s * x + c * y - 0.028, face - 0.088 * y + 0.001)
  const corners = [
    [-0.029, -0.082],
    [0.029, -0.082],
    [0.029, 0],
    [0.016, 0.011],
    [-0.016, 0.011],
    [-0.029, 0],
  ]
  const begin = b.finishes.length
  for (const [x, y] of corners) b.vertex(card(x, y), 0xe6bf81, F.tag, x, y)
  for (let j = 2; j < corners.length; j++) b.indices.push(begin, begin + j - 1, begin + j)
  b.rod(card(0, 0), hole.clone().add(V(0, 0, 0.0004)), 0.0056, 0x806334, F.iron, 1, 8)
}

function gift(
  b: Batch,
  x: number,
  z: number,
  y: number,
  w: number,
  h: number,
  d: number,
  yaw: number,
  id: number,
  tied: boolean,
) {
  const [paper, ribbon, pattern] = palette[id % palette.length]
  const k = Math.min(0.059, 0.13 * Math.min(w, d))
  const coat = [0xffc557, 0xffde85, 0xffcd72, 0xf8b444].includes(ribbon) ? F.gold : F.satin
  place(b, x, y, z, yaw, () => {
    const lip = Math.min(0.052, h * 0.22)
    b.box(0, (h - lip) / 2, 0, w - 0.009, h - lip, d - 0.009, paper, pattern, 0.84)
    b.box(0, h - lip * 0.5, 0, w, lip, d, paper, pattern, 1.04)
    for (const sign of [-1, 1]) {
      b.box(0, h * 0.5, sign * (d * 0.5 + 0.0006), k, h, 0.004, ribbon, coat, 0.98)
      b.box(sign * (w * 0.5 + 0.0006), h * 0.5, 0, 0.004, h, k, ribbon, coat, 0.91)
    }
    b.box(0, h + 0.0016, 0, k, 0.0032, d + 0.004, ribbon, coat)
    b.box(0, h + 0.004, 0, w + 0.004, 0.0029, k, ribbon, coat)
    if (tied) {
      bow(b, w, h + 0.004, d, k, ribbon, coat, 0.23 + 0.53 * Math.sin(id * 1.23))
      if (w > 0.24 && id % 3 === 2) tag(b, w, h, d, id % 2 === 0 ? 1 : -1)
    }
  })
  return y + h + 0.0055
}

export function makeParcels(yule = { value: 1 }) {
  const b = new Batch(),
    rng = randomSource(241225)
  const catalogue: Gift[] = [],
    shade = parcelShade()
  for (const q of stacks)
    place(b, q.x, q.y, q.z, q.yaw, () => {
      const { w, h, d, style: id } = q
      const receivers: Receiver[] = []
      function support<T>(
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        d: number,
        yaw: number,
        draw: () => T,
      ) {
        const from = b.finishes.length
        const value = draw()
        receivers.push({ x, y, z, w, h, d, c: Math.cos(yaw), s: Math.sin(yaw), from, to: b.finishes.length })
        return value
      }
      for (let j = 0; j < q.levels; j++) {
        const yaw = j === 0 ? 0 : 0.048
        support(0, h * j, 0, w, h, d, yaw, () =>
          place(b, 0, h * j, 0, yaw, () => crate(b, w, h, d, rng, j === q.levels - 1)),
        )
      }
      const ground = q.levels * h
      function box(
        x: number,
        z: number,
        bottom: number,
        width: number,
        height: number,
        depth: number,
        yaw: number,
        index: number,
        top: boolean,
      ) {
        catalogue.push({ base: id, x, z, y: bottom, w: width, h: height, d: depth, yaw, top, index })
        return support(x, bottom, z, width, height, depth, yaw, () =>
          gift(b, x, z, bottom, width, height, depth, yaw, index, top),
        )
      }
      // A few longer parcels are themselves stable shelves for the next
      // package. Bows only go on exposed tops, never between two cartons.
      const p = (id * 5 + 1) % 12
      if (id === 5 || id === 8) {
        // A deep boot carton with a contrasting jewellery box, and a pair
        // of upright packages on the opposite half of the same wooden lid.
        const sign = id === 5 ? -1 : 1
        const a = box(
          sign * w * 0.204,
          -0.002,
          ground,
          w * 0.49,
          id === 5 ? 0.216 : 0.311,
          d * 0.661,
          -0.078 * sign,
          p,
          false,
        )
        box(
          sign * w * 0.225,
          -0.021,
          a,
          w * 0.322,
          id === 5 ? 0.173 : 0.147,
          d * 0.38,
          0.197 * sign,
          p + 2,
          true,
        )
        box(
          -sign * w * 0.294,
          -d * 0.151,
          ground,
          w * 0.32,
          id === 5 ? 0.39 : 0.494,
          d * 0.456,
          0.102 * sign,
          p + 4,
          true,
        )
        box(-sign * w * 0.304, d * 0.253, ground, w * 0.294, 0.169, d * 0.237, -0.11 * sign, p + 8, true)
      } else if (q.levels) {
        const tall = id === 0 || id === 7
        const sign = id % 2 ? 1 : -1
        const a = box(
          -sign * w * 0.204,
          0.016,
          ground,
          w * 0.519,
          tall ? 0.347 : 0.245,
          d * 0.713,
          0.068 * sign,
          p,
          false,
        )
        box(
          -sign * w * 0.198,
          0.013,
          a,
          w * 0.368,
          id === 7 ? 0.271 : 0.183,
          d * 0.499,
          -0.19 * sign,
          p + 2,
          true,
        )
        box(
          sign * w * 0.295,
          -d * 0.136,
          ground,
          w * 0.326,
          tall ? 0.342 : 0.428,
          d * 0.479,
          0.064,
          p + 4,
          true,
        )
        box(sign * w * 0.294, d * 0.261, ground, w * 0.304, 0.156, d * 0.235, -0.063, p + 8, true)
      } else if (id === 2 || id === 6 || id === 9) {
        box(-w * 0.205, -0.036, ground, w * 0.513, 0.272, d * 0.59, 0.07, p, true)
        box(w * 0.277, 0.026, ground, w * 0.332, 0.184, d * 0.727, -0.08, p + 1, true)
      } else {
        const h1 = box(0, 0, ground, w * 0.84, h * 0.682, d * 0.89, -0.047, p, false)
        box(w * 0.013, 0.016, h1, w * 0.568, h * 0.646, d * 0.619, id === 3 ? -0.297 : 0.183, p + 3, true)
      }
      shade.stack(b, receivers)
    })
  const mesh = b.mesh('Pine slat crates, printed presents and silk ties', parcelMaterial(yule, shade.map))
  shade.apply(mesh.geometry)
  const userData = { crates: stacks.reduce((n, s) => n + s.levels, 0), gifts: catalogue.length, catalogue }
  return Object.assign(mesh, { userData })
}
