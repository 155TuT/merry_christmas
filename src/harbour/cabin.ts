import { type Vector3, type Material, Group, MathUtils } from 'three'
import {
  type HeightField,
  Batch,
  V,
  TAU,
  clamp,
  gridLevels,
  noise,
  randomStream,
  smooth,
} from './geometry.ts'
import { Finish as F } from './materials.ts'
import { makeRailing } from './railing.ts'
import { makeGarland } from './garland.ts'
import { roofPlane } from './roof.ts'

const RED = 0xb73c0f,
  OLD_RED = 0x611f13,
  IVORY = 0xfadfc8
const PINE = 0x9e815c,
  TAR = 0x49342a,
  STEEL = 0x625952
const WINDOW = 3.74,
  DOOR = 8.2
const EAVE = 5.08,
  RIDGE = 7.76,
  HALF_SPAN = 3.8
const PITCH = (RIDGE - EAVE) / HALF_SPAN

// Each board has a small bevel and a dark return. The rake cut follows
// the roof plane, so the planks do not protrude through the flashing.
type SidingPlane = (u: number, y: number, depth: number) => Vector3

function plank(
  batch: Batch,
  map: SidingPlane,
  u0: number,
  u1: number,
  base: number,
  top: (u: number) => number,
  thickness: number,
  ao: number,
) {
  const t = thickness,
    r = 0.016
  const section = [
    [u0, -0.055],
    [u0, t - r],
    [u0 + r, t],
    [u1 - r, t],
    [u1, t - r],
    [u1, -0.055],
  ]
  const shades = [0.23, 0.37, 1.0, 0.53, 0.21]
  for (let i = 0; i < 5; i++) {
    const [a, d0] = section[i],
      [b, d1] = section[i + 1]
    batch.quad(
      map(a, base, d0),
      map(b, base, d1),
      map(b, top(b), d1),
      map(a, top(a), d0),
      RED,
      F.OXIDE,
      ao * shades[i],
      a + base * 0.3,
    )
  }
  for (const upper of [false, true]) {
    const at = (u: number, d: number) => map(u, upper ? top(u) : base, d)
    batch.quad(at(u0, -0.055), at(u1, -0.055), at(u1, t), at(u0, t), RED, F.OXIDE, ao * 0.41)
  }
}

function siding(b: Batch, rng: () => number) {
  // Tarred floor beams and piers extend below grade on the landward side.
  b.box(0, 1.31, -6, 6.48, 1.38, 11.93, TAR, F.TIMBER, 0.43)
  for (const x of [-3.13, 0, 3.13]) {
    for (const z of [-0.2, -3.4, -6.6, -9.8, -11.8]) {
      b.rod(V(x, -1.25, z), V(x, 1.5, z), 0.17, TAR, F.TIMBER, 0.64)
    }
  }
  for (const front of [true, false]) {
    const z = front ? 0 : -12,
      dir = front ? 1 : -1
    const map: SidingPlane = (u, y, d) => V(dir * u, y, z + dir * d)
    const upper = (u: number) => RIDGE - 0.133 - Math.abs(u) * PITCH
    for (let i = 0; i < 26; i++) {
      const p = (i * 6.6) / 26 - 3.3,
        q = ((i + 1) * 6.6) / 26 - 3.3
      b.quad(
        map(p, 1.82, -0.047),
        map(q, 1.82, -0.047),
        map(q, upper(q), -0.047),
        map(p, upper(p), -0.047),
        OLD_RED,
        F.OXIDE,
        0.34,
      )
      const thickness = 0.009 + rng() * 0.013 + (i % 2) * 0.024
      plank(b, map, p + 0.006, q - 0.006, 1.9 + rng() * 0.038, upper, thickness, 0.78 + 0.46 * rng())
      for (const y of [2.37, 4.31, 6.42]) {
        const u = (p + q) / 2 + (rng() - 0.5) * 0.045
        if (y < upper(u) - 0.2) {
          b.rod(map(u, y, thickness), map(u, y, thickness + 0.005), 0.011, STEEL, F.IRON, 0.95, 5)
        }
      }
    }
  }

  for (const dir of [1, -1]) {
    const map: SidingPlane = (u, y, d) => V(dir * (3.3 + d), y, -u)
    const hole = [
      [WINDOW - 0.787, WINDOW + 0.787, 3.402, 4.883],
      [DOOR - 0.633, DOOR + 0.633, 1.86, 4.802],
    ]
    for (let i = 0; i < 49; i++) {
      const a = (i * 12) / 49,
        d = ((i + 1) * 12) / 49
      const depth = 0.008 + rng() * 0.014 + (i % 2) * 0.019
      const dye = 0.78 + rng() * 0.36
      let spans = [[a, d, 1.902, 5.32]]
      if (dir === 1) {
        for (const [left, right, bottom, top] of hole) {
          if (a >= right || d <= left) continue
          spans = []
          if (a < left) spans.push([a, left, 1.902, 5.32])
          if (d > right) spans.push([right, d, 1.902, 5.32])
          const start = Math.max(a, left),
            end = Math.min(d, right)
          if (bottom > 1.903) spans.push([start, end, 1.902, bottom])
          spans.push([start, end, top, 5.32])
        }
      }
      for (const [u, v, lo, hi] of spans) {
        if (v - u < 0.034) continue
        b.quad(
          map(u, lo, -0.049),
          map(v, lo, -0.049),
          map(v, hi, -0.049),
          map(u, hi, -0.049),
          OLD_RED,
          F.OXIDE,
          0.27,
        )
        plank(b, map, u + 0.005, v - 0.005, lo, () => hi, depth, dye)
      }
    }
    for (const z of [0, -12]) {
      b.box(dir * 3.27, 3.59, z, 0.195, 3.45, 0.16, IVORY, F.LIME, 0.89)
      b.box(dir * 3.31, 3.55, z === 0 ? -0.085 : -11.915, 0.112, 3.38, 0.177, IVORY, F.LIME, 0.69)
    }
  }
}

function joinery(b: Batch) {
  const w = -WINDOW
  // A lit cove behind the reveal gives the curtains parallax behind the
  // six lights of the sash. The sill and the crossbars actually occlude it.
  b.box(3.199, 4.14, w, 0.022, 2.08, 3.38, 0xffa74d, F.ROOM)
  b.box(3.226, 4.12, w - 0.18, 0.019, 1.97, 0.25, 0xffce79, F.ROOM, 1.22)
  b.box(3.246, 4.12, w + 0.45, 0.012, 1.97, 0.46, 0xff933c, F.ROOM, 0.74)
  for (let i = 0; i < 7; i++) {
    b.box(3.246, 4.14, w - 0.77 + i * 0.054, 0.014, 1.95, 0.038, 0xffb762, F.ROOM, 0.82 + 0.08 * (i % 2))
  }
  for (const s of [-1, 1]) {
    b.box(3.337, 4.14, w + s * 0.776, 0.091, 1.49, 0.075, 0xffebc3, F.LIME, 1.08)
    b.box(3.374, 4.14, w + s * 0.774, 0.086, 1.592, 0.126, IVORY, F.LIME, 0.95)
    b.box(3.362, 4.14 + s * 0.739, w, 0.102, 0.138, 1.69, IVORY, F.LIME, 1.02)
    b.box(3.375, 4.14 + s * 0.221, w, 0.042, 0.056, 1.44, 0xd6b68a, F.LIME, 0.61)
  }
  b.box(3.375, 4.14, w, 0.059, 1.355, 0.089, 0xf9dcb2, F.LIME, 0.78)
  b.box(3.401, 3.302, w, 0.23, 0.089, 1.82, IVORY, F.LIME, 0.93)
  b.box(3.399, 4.976, w, 0.197, 0.065, 1.775, IVORY, F.LIME, 0.9)
  b.box(3.442, 3.353, w, 0.13, 0.025, 1.59, 0xf8f3ef, F.POWDER)

  const door = -DOOR
  b.box(3.215, 3.397, door, 0.13, 2.98, 1.39, OLD_RED, F.OXIDE, 0.56)
  for (let i = 0; i < 9; i++) {
    b.box(3.299, 3.405, door + (i - 4) * 0.132, 0.053, 2.773, 0.127, 0x8d391f, F.OXIDE, 0.84 + (i % 3) * 0.04)
  }
  for (const s of [-1, 1]) {
    b.box(3.35, 3.413, door + s * 0.645, 0.14, 2.918, 0.104, IVORY, F.LIME, 1.18)
  }
  for (const y of [2.45, 4.36]) {
    b.box(3.34, y, door - 0.478, 0.038, 0.066, 0.276, STEEL, F.IRON)
  }
  b.box(3.35, 4.847, door, 0.151, 0.16, 1.45, IVORY, F.LIME, 1.17)
  b.box(3.468, 1.953, door, 0.446, 0.153, 1.515, PINE)
  b.box(3.538, 1.551, door, 0.323, 0.79, 1.38, TAR)
  b.box(3.36, 3.206, door + 0.397, 0.053, 0.226, 0.084, 0xcb9c61, F.IRON)
  b.rod(V(3.386, 3.23, door + 0.4), V(3.46, 3.23, door + 0.4), 0.024, STEEL, F.IRON)
  b.rod(V(3.46, 3.23, door + 0.4), V(3.46, 3.23, door + 0.27), 0.019, 0xddae71, F.IRON)
  // Unlit wall lantern. A wrought-iron bracket, hood and four guards
  // keep the frosted glass recessed beneath the eaves.
  const z = door + 1.18
  b.box(3.347, 4.474, z, 0.096, 0.303, 0.173, STEEL, F.IRON)
  b.box(3.428, 4.581, z, 0.244, 0.044, 0.05, STEEL, F.IRON)
  b.rod(V(3.533, 4.366, z), V(3.533, 4.542, z), 0.067, 0xb49b79, F.OAK)
  for (const y of [4.365, 4.548]) {
    b.rod(V(3.533, y - 0.018, z), V(3.533, y + 0.018, z), y > 4.5 ? 0.115 : 0.085, STEEL, F.IRON)
  }
  for (const dx of [-0.052, 0.052]) {
    for (const dz of [-0.052, 0.052]) {
      b.rod(V(3.533 + dx, 4.378, z + dz), V(3.533 + dx, 4.537, z + dz), 0.009, STEEL, F.IRON, 1, 5)
    }
  }
}

function roof(b: Batch) {
  const sheets = []
  for (const sign of [-1, 1]) {
    sheets.push(...roofPlane(b, sign, HALF_SPAN, RIDGE, EAVE))
    const x = sign * HALF_SPAN
    b.quad(
      V(0, RIDGE - 0.062, 0.19),
      V(x, EAVE - 0.062, 0.19),
      V(x, EAVE - 0.062, -12.19),
      V(0, RIDGE - 0.062, -12.19),
      TAR,
      F.TIMBER,
      0.29,
    )
    for (const [z, dir] of [
      [0.192, 1],
      [-12.192, -1],
    ]) {
      const color = dir > 0 ? IVORY : 0x685444
      const trim = dir > 0 ? F.LIME : F.TIMBER
      b.beam(V(-sign * 0.033, RIDGE - 0.151, z), V(x, EAVE - 0.151, z), 0.13, 0.256, color, trim)
      b.beam(
        V(0, RIDGE - 0.059, z + dir * 0.064),
        V(x, EAVE - 0.059, z + dir * 0.064),
        0.031,
        0.088,
        color,
        trim,
        1.1,
      )
      b.beam(
        V(0, RIDGE + 0.016, z - dir * 0.018),
        V(x, EAVE + 0.016, z - dir * 0.018),
        0.146,
        0.026,
        0x635e50,
        F.IRON,
      )
    }
    b.box(x - sign * 0.092, EAVE - 0.093, -6, 0.132, 0.172, 12.39, 0x412f22)
    b.box(x - sign * 0.032, EAVE - 0.046, -6, 0.062, 0.081, 12.39, 0x463c32, F.IRON)
    for (let i = 0; i < 14; i++) {
      const z = -0.07 - i * 0.91
      b.beam(V(sign * 3.24, 5.237, z), V(x * 0.972, EAVE - 0.092, z), 0.097, 0.122, PINE, F.TIMBER, 0.71)
    }
  }
  b.rod(V(0, RIDGE - 0.039, 0.242), V(0, RIDGE - 0.039, -12.242), 0.083, 0x514942, F.IRON, 0.58, 12)
  return sheets
}

// The powder is displaced geometry. Exposing the boards happens by lowering
// the field below plank height, including the small scoops along its margins.
export function powder(
  b: Batch,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
  wear: HeightField,
  ao: number,
  edgeDistance?: HeightField,
) {
  const w = x1 - x0,
    length = z1 - z0
  const fringe = Math.min(0.171, Math.min(w, length) * 0.23)
  const rows = Math.max(4, Math.ceil(length * 9))
  b.grid(Math.max(4, Math.ceil(w * 9)), rows, (u, v, _i, j) => {
    const x = x0 + u * w
    // Align the two parts of the L-shaped wharf on a common lattice.
    const z = edgeDistance ? z0 + Math.min(length, (rows - j) / 9) : z1 - v * length
    const h =
      noise(x * 0.86, z * 0.92) * 0.065 + noise(x * 3.8, z * 4.6) * 0.032 + noise(x * 9.4, z * 8.3) * 0.023
    const rim = edgeDistance ? edgeDistance(x, z) : Math.min(u * w, (1 - u) * w, v * length, (1 - v) * length)
    const height = y + Math.max(-0.025, h - wear(x, z) - 0.134 * (1 - smooth(rim / fringe)))
    b.vertex(V(x, height, z), 0xc1c5b2, F.POWDER, x, z, ao * (0.86 + 0.21 * clamp(h / 0.1)))
  })
}

function wharf(b: Batch, rng: () => number) {
  const y = 1.9
  const edge: HeightField = (x, z) =>
    Math.min(x + 3.42, 6.45 - x, z + 15.27, -7.52 - z, Math.max(x - 3.24, -11.99 - z))
  for (const [x0, x1, z1] of [
    [3.24, 6.45, -7.52],
    [-3.42, 3.24, -11.99],
  ]) {
    const count = Math.ceil((z1 + 15.29) / 0.192)
    const step = (z1 + 15.29) / count
    for (let i = 0; i < count; i++) {
      b.box(
        (x0 + x1) / 2,
        y - 0.046 + 0.009 * rng(),
        -15.29 + (i + 0.5) * step,
        x1 - x0,
        0.087,
        step - 0.008,
        PINE,
        F.TIMBER,
        0.64 + rng() * 0.31,
      )
    }
    powder(
      b,
      x0,
      x1,
      -15.27,
      z1,
      y,
      (x, z) => {
        const patch = Math.exp(-((x - 4.46) ** 2 * 0.84 + (z + 10.06) ** 2 * 0.49))
        return 0.014 + 0.097 * patch + 0.03 * noise(x * 0.54, z * 0.54)
      },
      0.63,
      edge,
    )
  }
  for (const x of [3.37, 4.82, 6.32]) b.box(x, 1.734, -11.39, 0.187, 0.213, 7.833, TAR)
  for (const z of [-12.22, -15.17]) b.box(0, 1.727, z, 6.82, 0.233, 0.142, TAR)

  const trims = makeRailing(b)
  // Through-bolted iron eye on the outer corner. The port boat's
  // standing end passes through its centre and bears on the lower lip.
  b.box(6.452, 1.856, -15.146, 0.028, 0.132, 0.129, STEEL, F.IRON)
  b.rod(V(6.27, 1.85, -15.146), V(6.511, 1.85, -15.146), 0.017, STEEL, F.IRON)
  b.grid(18, 7, (u, v) => {
    const r = 0.047 + 0.012 * Math.cos(v * TAU)
    const p = V(
      6.503 + r * Math.cos(u * TAU),
      1.911 + r * Math.sin(u * TAU),
      -15.146 + 0.012 * Math.sin(v * TAU),
    )
    b.vertex(p, STEEL, F.IRON, u * 0.295, v * 0.075)
  })
  return trims
}

export function makeCabin(material: Material) {
  const cabin = new Group()
  cabin.name = 'Rorbu · 6.6 × 12 m'
  cabin.rotation.y = MathUtils.degToRad(-17)
  cabin.position.set(-10.745, 0, -21.89)
  const b = new Batch(),
    rng = randomStream(278144)
  siding(b, rng)
  joinery(b)
  const trims = wharf(b, rng)
  const sheets = [...trims, ...roof(b)]
  const garland = makeGarland(b, material, { halfSpan: HALF_SPAN, ridge: RIDGE, eave: EAVE })
  const building = b.mesh('Boathouse, window recess and timber wharf', garland.material)
  const setDetail = gridLevels(building.geometry, [...sheets, ...garland.leaves])
  building.onBeforeRender = garland.view
  cabin.add(building)
  const windowPosition = cabin.localToWorld(V(3.4, 4.14, -WINDOW))
  return { cabin, windowPosition, setDetail, garland }
}
