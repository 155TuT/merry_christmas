import {
  type Material,
  type Vector3,
  type WebGLRenderer,
  Color,
  DataTexture,
  FloatType,
  RGBAFormat,
} from 'three'
import { type Batch, type Grid, TAU, V, clamp, randomStream } from './geometry.ts'
import { Finish as F } from './materials.ts'
import { illuminatedJoinery, Trim } from './garland-light.ts'

export interface EaveBulb {
  position: Vector3
  color: Color
  power: number
  radius: number
}

interface Gable {
  halfSpan: number
  ridge: number
  eave: number
}

const BRASS = 0xb49669,
  DARK = 0x372c22,
  WIRE = 0x192f23
const LEAVES = [0x267348, 0x15573d, 0x175440, 0x369454, 0x124835, 0x44884b, 0x1f6543]
const GOLD = 0xffc879,
  RUBY = 0xff3522,
  FIR = 0x32e68b,
  BLUE = 0x5596ff,
  AMBER = 0xff9e42
const GLOBES = [GOLD, RUBY, GOLD, FIR, AMBER, BLUE, GOLD, RUBY, AMBER, FIR, RUBY, GOLD, FIR, GOLD, BLUE, RUBY]
const frontLampCount = 24,
  sideLampCount = 30

// Exact catenary through two unequal anchor points. Tension is set by the
// available slack; the lamp sockets are spaced along the curve, not in X.
export function festoonSpan(start: Vector3, end: Vector3, sag: number) {
  const line = end.clone().sub(start),
    rise = line.y
  line.y = 0
  const span = line.length(),
    across = line.clone().normalize()
  const a = (span * span * Math.hypot(1, rise / span)) / (8 * sag)
  const d = (0.5 * span) / a,
    middle = Math.asinh(rise / (2 * a * Math.sinh(d)))
  const lo = middle - d,
    h0 = Math.sinh(lo),
    y0 = Math.cosh(lo)
  const extent = Math.sinh(middle + d) - h0
  const sample = (t: number) => {
    const slope = h0 + t * extent
    const point = start.clone().addScaledVector(across, a * (Math.asinh(slope) - lo))
    point.y += a * (Math.hypot(1, slope) - y0)
    return { point, tangent: across.clone().setY(slope).normalize() }
  }
  return { length: a * extent, sample }
}

// Tapered glass, berries and their sockets share a watertight lathe profile.
// The first and last rows have finite radius and are closed by end caps.
function lathe(
  b: Batch,
  p: Vector3,
  sides: number,
  profile: number[][],
  color: number,
  finish: number,
  offset: number,
  ao = 1,
) {
  const row = profile.length - 1
  const { first } = b.grid(sides, row, (t, s, _i, j) => {
    const [y, r] = profile[j],
      angle = TAU * t
    b.vertex(V(p.x + r * Math.cos(angle), p.y + y, p.z - r * Math.sin(angle)), color, finish, offset, s, ao)
  })
  for (const k of [0, row]) {
    const root = first + k * (sides + 1)
    for (let i = 1; i < sides - 1; i++) {
      if (k === 0) b.indices.push(root, root + i + 1, root + i)
      else b.indices.push(root, root + i, root + i + 1)
    }
  }
}

// Holly blades are creased down the midrib. Each side has its own sequence
// of recurved spines, with a lighter margin on the windward leaves.
function leaflet(b: Batch, rng: () => number, base: Vector3, grow: Vector3, outward: Vector3, cold: boolean) {
  const length = 0.086 + rng() * 0.073
  const width = length * (0.195 + rng() * 0.113)
  const side = outward
    .clone()
    .cross(grow)
    .normalize()
    .applyAxisAngle(grow, (rng() - 0.5) * 1.28)
  const normal = grow.clone().cross(side)
  const margin = [0.04, 0.56, 0.98, 0.63, 1.17, 0.73, 1.02, 0.44, 0.04]
  const pigment = LEAVES[Math.floor(rng() * LEAVES.length)]
  const wax = 0.87 + 0.33 * rng()
  const bend = (rng() - 0.51) * 0.35
  return b.grid(2, 8, (u, t, _i, j) => {
    const k = 1 - 2 * u
    const spine = (j === 2 || j === 4 || j === 6) && k !== 0
    const along = t + ((spine ? 0.044 : 0) + 0.014 * k) * (t > 0 && t < 1 ? 1 : 0)
    const distance = Math.sin(t * Math.PI)
    const p = base
      .clone()
      .addScaledVector(grow, length * along)
      .addScaledVector(side, k * width * margin[j] * (0.87 + 0.22 * rng()))
      .addScaledVector(
        normal,
        length * (bend * t * t + distance * (k === 0 ? 0.083 : 0.025) + (spine ? 0.04 : 0)),
      )
    // Patchy rime lies only on the upper margins; the lacquered lower
    // leaves retain their green even when partly buried in spindrift.
    const rim = cold && k * side.y > 0.18 && j > 1 && j < 8
    const dye = rim ? 0xd2e3dd : pigment
    b.vertex(p, dye, Trim.LEAF, k, t, wax * (k === 0 ? 1.18 : 0.82) * (0.46 + 0.54 * Math.sin(t * 1.94)))
  })
}

function holly(
  b: Batch,
  rng: () => number,
  base: Vector3,
  axis: Vector3,
  up: Vector3,
  face: Vector3,
  n: number,
  cold: boolean,
  leaves: Grid[],
) {
  // A short radial petiole at each node carries alternate, twisted leaves.
  const pitch = (rng() - 0.5) * 1.24
  const branch = face
    .clone()
    .multiplyScalar(0.36 + 0.53 * rng())
    .addScaledVector(up, pitch)
    .addScaledVector(axis, (rng() - 0.5) * 1.43)
    .normalize()
  const crotch = base.clone().addScaledVector(branch, 0.043 + 0.04 * rng())
  b.rod(base, crotch, 0.005, 0x6e6130, Trim.STEM, 0.91, 4)
  const nLeaves = n % 3 === 0 ? 4 : 3
  for (let i = 0; i < nLeaves; i++) {
    const angle = i * 2.399 + pitch + (0.72 * rng() - 0.36)
    const grow = axis
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(up, 0.82 * Math.sin(angle) + pitch * 0.59)
      .addScaledVector(face, 0.13 + 0.63 * rng())
      .normalize()
    leaves.push(leaflet(b, rng, crotch, grow, face, cold && grow.y > 0.07))
  }
  if ((cold && n % 2 === 1) || n % 9 === 2) {
    // Sheltered pockets on the upper surface of the bough catch powder.
    // Keep the lip embedded in the 18 mm radius stem.
    const extent = 0.041 + 0.025 * Math.abs(pitch)
    b.grid(4, 6, (u, t) => {
      const loc = 2 * u - 1,
        s = 2 * t - 1
      const w = loc * 0.014 * (1 - 0.26 * s * s)
      const height =
        0.007 + 0.029 * (1 - loc * loc) * (1 - s * s) * (0.89 + 0.23 * Math.cos(9 * s + 7 * loc + n))
      const p = base
        .clone()
        .addScaledVector(axis, s * extent)
        .addScaledVector(face, w)
        .addScaledVector(up, height)
      b.vertex(p, 0xdbe8e4, F.POWDER, w, s * extent, 0.82 + 0.15 * Math.abs(pitch))
    })
  }
  if (n % 4 !== 0) return
  const bunch = crotch.clone().addScaledVector(face, 0.054)
  b.rod(crotch, bunch, 0.004, 0x9a6136, Trim.STEM, 0.85, 4)
  const phase = 16 * rng()
  for (let i = 0; i < 4; i++) {
    const r = 0.013 + 0.005 * rng(),
      theta = phase + (i * TAU) / 3
    const p =
      i === 3
        ? bunch.clone().addScaledVector(face, 0.024)
        : bunch
            .clone()
            .addScaledVector(up, 0.018 * Math.cos(theta))
            .addScaledVector(axis, 0.018 * Math.sin(theta))
    const profile = [
      [-0.93 * r, 0.36 * r],
      [-0.37 * r, 0.92 * r],
      [0.37 * r, 0.92 * r],
      [0.94 * r, 0.34 * r],
    ]
    lathe(b, p, 7, profile, i === 3 ? 0xeb3421 : 0xbe2014, Trim.BERRY, i, 0.93 + 0.23 * rng())
  }
}

function bauble(b: Batch, rng: () => number, anchor: Vector3, outward: Vector3, bulbs: EaveBulb[]) {
  const index = bulbs.length,
    dye = GLOBES[index % GLOBES.length]
  const scale = 0.92 + 0.17 * rng()
  const length = (0.155 + 0.037 * outward.z + rng() * 0.068) * scale
  const position = anchor.clone().addScaledVector(outward, 0.023 + rng() * 0.026)
  position.y -= length
  const wireEnd = position.clone().setY(position.y + 0.073 * scale)
  b.rod(anchor, wireEnd, 0.0043, WIRE, Trim.STEM, 0.83, 5)
  lathe(
    b,
    position,
    8,
    [
      [0.03, 0.016],
      [0.044, 0.02],
      [0.071, 0.013],
      [0.075, 0.009],
    ].map((pair) => pair.map((x) => x * scale)),
    WIRE,
    Trim.STEM,
    0,
  )
  b.rod(
    position.clone().setY(position.y + 0.03 * scale),
    position.clone().setY(position.y + 0.039 * scale),
    0.018 * scale,
    BRASS,
    F.IRON,
    1.17,
    8,
  )
  const profile = [
    [-0.04, 0.004],
    [-0.035, 0.016],
    [-0.023, 0.026],
    [-0.007, 0.031],
    [0.012, 0.027],
    [0.026, 0.016],
    [0.033, 0.012],
  ]
  lathe(
    b,
    position,
    9,
    profile.map((pair) => pair.map((x) => x * scale)),
    dye,
    Trim.GLASS,
    index,
  )
  const power = (0.89 + 0.22 * rng()) * (dye === FIR ? 0.66 : dye === BLUE ? 0.83 : dye === RUBY ? 1.09 : 1)
  bulbs.push({ position, color: new Color(dye), power, radius: 0.031 * scale })
}

function attach(b: Batch, p: Vector3, out: Vector3, standoff: number) {
  const at = (t: number) => p.clone().addScaledVector(out, t)
  b.rod(at(-standoff), at(-standoff + 0.024), 0.031, BRASS, F.IRON, 0.71, 8)
  b.rod(at(-standoff), at(0.021), 0.009, DARK, F.IRON, 0.83, 6)
  b.rod(at(0.016), at(0.019).add(V(0, 0.043, 0)), 0.008, BRASS, F.IRON, 0.72, 6)
}

function run(
  b: Batch,
  rng: () => number,
  start: Vector3,
  end: Vector3,
  out: Vector3,
  count: number,
  perSpan: number,
  bulbs: EaveBulb[],
  leaves: Grid[],
) {
  const step = end
    .clone()
    .sub(start)
    .multiplyScalar(1 / count)
  const origin = start.clone()
  const front = out.z > 0
  const standoff = front ? 0.071 : 0.104
  if (!front || start.x < 0) attach(b, origin, out, standoff)
  for (let k = 0; k < count; k++) {
    const target = origin.clone().add(step)
    const curve = festoonSpan(origin, target, (front ? 0.086 : 0.108) + rng() * 0.056)
    attach(b, target, out, standoff)
    // The insulated lighting cable is clipped to the plait under the leaf
    // canopy. It remains clear of the wet branch tips and supports no foliage.
    const cordAt = (t: number) => {
      const { point } = curve.sample(t)
      return point.addScaledVector(out, 0.064).add(V(0, -0.032 - 0.021 * Math.sin(Math.PI * t), 0))
    }
    for (const garland of [true, false]) {
      b.grid(6, 16, (s, t) => {
        const { point, tangent } = curve.sample(t),
          up = out.clone().cross(tangent)
        const r = garland ? 0.018 : 0.005
        const p = (garland ? point : cordAt(t))
          .addScaledVector(up, Math.cos(s * TAU) * r)
          .addScaledVector(out, Math.sin(s * TAU) * r)
        b.vertex(p, garland ? 0x315134 : WIRE, Trim.STEM, s, t)
      })
    }
    for (const t of [0, 0.5, 1]) b.rod(curve.sample(t).point, cordAt(t), 0.005, DARK, F.IRON, 0.67, 5)
    const nodes = Math.ceil(curve.length / 0.072)
    for (let n = 0; n < nodes; n++) {
      const u = (n + 0.32 + 0.36 * rng()) / nodes
      const { point, tangent } = curve.sample(u)
      const up = out.clone().cross(tangent)
      holly(b, rng, point, tangent, up, out, n, front && rng() > 0.59, leaves)
    }
    for (let i = 0; i < perSpan; i++) bauble(b, rng, cordAt((i + 0.47 + 0.06 * rng()) / perSpan), out, bulbs)
    origin.copy(target)
  }
}

export function makeGarland(b: Batch, material: Material, { halfSpan, ridge, eave }: Gable) {
  const rng = randomStream(8397217),
    bulbs: EaveBulb[] = [],
    leaves: Grid[] = []
  const gable = halfSpan - 0.037,
    z = 0.317
  const left = V(-gable, eave - 0.171, z),
    right = V(gable, eave - 0.171, z)
  const peak = V(0, ridge - 0.197, z),
    face = V(0, 0, 1)
  const side = V(halfSpan + 0.064, eave - 0.097, 0.169),
    end = side.clone().setZ(-12.096)
  run(b, rng, left, peak, face, 3, frontLampCount / 6, bulbs, leaves)
  run(b, rng, peak, right, face, 3, frontLampCount / 6, bulbs, leaves)
  run(b, rng, side, end, V(1, 0, 0), 6, sideLampCount / 6, bulbs, leaves)
  const corner = V(side.x, eave - 0.145, z)
  b.rod(right, corner, 0.012, 0x315134, Trim.STEM)
  b.rod(corner, side, 0.012, 0x315134, Trim.STEM)
  const bend = corner.clone().add(V(0.054, -0.032, 0.054))
  b.rod(right.clone().add(V(0, -0.032, 0.064)), bend, 0.005, WIRE, Trim.STEM, 0.8, 5)
  b.rod(bend, side.clone().add(V(0.064, -0.032, 0)), 0.005, WIRE, Trim.STEM, 0.8, 5)
  holly(b, rng, corner, V(0.707, 0, -0.707), V(0, 1, 0), V(0.707, 0, 0.707), 0, true, leaves)

  // One row per quantity. The same radiances drive the glass and the
  // inverse-square spill on the building, without a light per socket.
  const data = new Float32Array(bulbs.length * 8),
    drive = { value: 1 }
  bulbs.forEach(({ position, color, power, radius }, i) => {
    position.toArray(data, i * 4)
    data[i * 4 + 3] = power
    color.toArray(data, (i + bulbs.length) * 4)
    data[(i + bulbs.length) * 4 + 3] = radius
  })
  const sources = new DataTexture(data, bulbs.length, 2, RGBAFormat, FloatType)
  sources.name = 'Local eave sources and glass dyes'
  sources.needsUpdate = true
  const viewport = { value: 0 }
  const illuminated = illuminatedJoinery(material, {
    drive,
    sources,
    viewport,
    frontLampCount,
    sideLampCount,
    gable,
    sideStart: side.z,
    sideLength: side.z - end.z,
  })
  function update(seconds: number, light = 1) {
    // A quiet current fluctuation shared by the string, never a chase.
    drive.value = clamp(light) * (0.991 + 0.006 * Math.sin(seconds * 0.89) + 0.003 * Math.sin(seconds * 2.1))
  }
  function view(renderer: WebGLRenderer) {
    viewport.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height
  }
  update(0)
  return { material: illuminated, bulbs, drive, sources, update, view, leaves }
}
