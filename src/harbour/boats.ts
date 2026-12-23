import type { Material } from 'three'
import type { seaLevel } from '../sea/waves.ts'
import { Batch, V, TAU, noise, randomStream, smooth } from './geometry.ts'
import { powder } from './cabin.ts'
import { Finish as F } from './materials.ts'
import { pontoonSite } from './layout.ts'

// Longitudinal stations are measured from amidships. Local +Z points
// inshore. All elevations are relative to the undisturbed waterline.
const RED_OAK = 0xc88146,
  OIL = 0x985734,
  RIB = 0x72523a,
  TAR = 0x413021
const END_IRON = 0x9a9e92,
  SNOW = 0xd0d4bf
const berths = [
  { near: [1.34, -39.6], far: [6.23, -46.1], beam: 2.3, name: 'Port clinker boat' },
  { near: [6.16, -33.1], far: [9.69, -40.7], beam: 2.43, name: 'Starboard clinker boat' },
  pontoonSite,
]

function oars(b: Batch, side: number) {
  // Loom, narrow handle and tapered blade form a continuous elliptical
  // section. The two blades sit side by side across the raised thwarts.
  const profile = [
    [-2.233, 0.013, 0.013],
    [-2.218, 0.022, 0.022],
    [-1.87, 0.02, 0.02],
    [-1.805, 0.036, 0.036],
    [-0.77, 0.041, 0.041],
    [0.62, 0.035, 0.035],
    [1.19, 0.033, 0.03],
    [1.32, 0.064, 0.021],
    [1.77, 0.089, 0.017],
    [2.108, 0.085, 0.011],
    [2.19, 0.062, 0.009],
    [2.23, 0.001, 0.005],
  ]
  for (const n of [0, 1]) {
    const center = (z: number) => side * (0.528 - n * 0.235 - z * 0.044)
    const height = (z: number) => 0.579 - z * 0.005
    b.grid(10, profile.length - 1, (t, _s, _i, j) => {
      const [z, rx, ry] = profile[j]
      const p = V(center(z) + rx * Math.cos(t * TAU), height(z) + ry * Math.sin(t * TAU), z + 0.086 * n)
      b.vertex(p, 0xbd945a, F.OAK, t * rx * TAU, z, j < 3 ? 0.73 : 0.98)
    })
    b.rod(
      V(center(-0.966), height(-0.966), -0.966),
      V(center(-0.79), height(-0.79), -0.79),
      0.044,
      0x7a502b,
      F.OAK,
    )
  }
}

function coiledLine(b: Batch, side: number, z: number) {
  // Loose eight-metre warp laid in a spiral on the floorboards.
  b.grid(6, 119, (u, v) => {
    const a = u * TAU,
      t = v * TAU * 6.69
    const r = 0.078 + 0.191 * v + 0.013 * Math.cos(a)
    const x = side * 0.19 + r * Math.cos(t)
    const y = 0.19 + 0.013 * Math.sin(a) + 0.005 * Math.sin(t * 2)
    b.vertex(V(x, y, z + r * Math.sin(t) * 1.13), 0xa28b60, F.OAK, u * 0.077, v * 8.0)
  })
}

function boatGeometry(length: number, width: number, index: number) {
  const b = new Batch(),
    rng = randomStream(14322 + index)
  const half = length / 2,
    beam = width / 2
  const timber = index === 0 ? RED_OAK : 0xb87240
  const wash = index === 0 ? 0xb28e61 : 0x667658
  const planks = 7
  const eyes = []
  // The rising stem and sternpost shorten the keel. Separate ruled
  // strakes overlap, so the seams cast their own occlusion lines.
  function hull(u: number, t: number, side: number, outset = 0) {
    const edge = Math.abs(u)
    const along = half * u * (0.896 + 0.104 * t)
    const keel = -0.526 + 0.44 * edge ** 2.8
    const gunwale = 0.658 + (u < 0 ? 0.572 : 0.411) * edge ** 2.32
    const section = (1 - (edge * 0.998) ** 1.93) ** 0.72
    const breadth = 0.035 + beam * section * Math.sin(t * 1.42) ** 0.71
    const x = side * Math.max(0.015, breadth + outset)
    return V(x, keel + (gunwale - keel) * t, along)
  }
  // Slice the rising sections at a fixed water-relative height. Cutting
  // the sole at a constant strake number would push it out through the bow.
  function atHeight(u: number, y: number, side: number, inset = 0) {
    const bottom = hull(u, 0, side).y,
      rim = hull(u, 1, side).y
    return hull(u, (y - bottom) / (rim - bottom), side, -inset)
  }
  function endCut(x: number, end: number) {
    let lo = 0,
      hi = 1
    for (let i = 0; i < 12; i++) {
      const u = 0.5 * (lo + hi)
      if (atHeight(u * end, 0.138, 1, 0.039).x > x) lo = u
      else hi = u
    }
    return atHeight(lo * end, 0.138, 1).z
  }

  const segments = 34
  for (const side of [-1, 1]) {
    for (let i = 0; i < planks; i++) {
      const lo = i / planks,
        hi = (i + 1) / planks
      const patina = 0.87 + rng() * 0.25
      for (const inner of [false, true]) {
        b.grid(segments, 2, (s, r) => {
          const u = 2 * s - 1,
            t = lo + (hi - lo) * r
          const point = hull(u, t, side, inner ? -0.031 : 0.024 * (1 - r))
          const color = inner ? OIL : timber
          const shade = inner ? 0.4 + t * 0.46 : 1 - r ** 4 * 0.37
          b.vertex(point, color, inner ? F.OAK : F.HULL, 0.54 * i + 0.19 * r, s * length, shade * patina)
        })
      }
      for (const end of [0, 1]) {
        if (end === 1 && i + 1 !== planks) continue
        b.grid(segments, 1, (s, f) => {
          const p = hull(2 * s - 1, end ? hi : lo, side, f ? 0.024 : -0.031)
          b.vertex(p, OIL, F.HULL, f * 0.055, s * length, 0.48)
        })
      }
    }

    // The washboard, oiled rubbing strake and dusting on the gunwale
    // run continuously, even where the sheer sweeps up at the stems.
    b.grid(segments, 1, (s, t) => {
      const p = hull(2 * s - 1, 1, side, 0.033)
      p.y += t * 0.104 - 0.077
      b.vertex(p, wash, F.OAK, t * 0.104, s * length, 0.83)
    })
    b.grid(segments, 1, (s, t) => {
      const p = hull(2 * s - 1, 1, side, t * 0.125 - 0.092)
      p.y += 0.027
      b.vertex(p, wash, F.OAK, t * 0.125, s * length, 0.92)
    })
    b.grid(segments * 2, 2, (s, t) => {
      const p = hull(2 * s - 1, 1, side, t * 0.105 - 0.083)
      p.y += 0.019 + 0.045 * noise(p.z * 3.8, side + t * 0.7) - 0.015 * Math.abs(2 * t - 1)
      b.vertex(p, SNOW, F.POWDER, t * 0.105, s * length, 0.72)
    })
    for (let i = -5; i <= 5; i++) {
      const u = i / 6.4
      let prev = hull(u, 0.44, side, -0.054)
      for (let j = 1; j <= 4; j++) {
        const p = hull(u, 0.44 + j * 0.137, side, -0.054)
        b.beam(prev, p, 0.068, 0.057, RIB, F.OAK, 0.81)
        prev = p
      }
    }
    for (const u of [-0.332, 0.326]) {
      const p = hull(u, 1, side, -0.021)
      b.box(p.x, p.y + 0.047, p.z, 0.092, 0.086, 0.181, TAR)
      b.rod(p.clone().add(V(0, 0.07, 0)), p.clone().add(V(0, 0.171, 0)), 0.019, END_IRON, F.IRON)
      b.rod(p.clone().add(V(0, 0.171, -0.051)), p.clone().add(V(0, 0.171, 0.051)), 0.012, END_IRON, F.IRON)
    }
  }
  b.grid(segments, 3, (s, t, _i, j) => {
    const p = hull(s * 2 - 1, 0, 1)
    p.x = (j < 2 ? -1 : 1) * 0.059
    p.y -= j === 1 || j === 2 ? 0.104 : 0
    b.vertex(p, TAR, F.HULL, t * 0.33, p.z)
  })
  for (const end of [-1, 1]) {
    const a = hull(end, 0, 1).setX(0)
    const c = hull(end, 1, 1).setX(0)
    b.beam(a, c, 0.152, 0.169, OIL, F.HULL, 0.75)
    b.beam(
      c.clone().add(V(0, -0.19, end * -0.035)),
      c.clone().add(V(0, 0.211, end * 0.036)),
      0.095,
      0.107,
      TAR,
    )
    const side = index ? -1 : 1
    const eye = hull(end * 0.853, 1, side, -0.032)
    b.box(eye.x, eye.y + 0.038, eye.z, 0.11, 0.078, 0.16, TAR)
    b.rod(eye, eye.clone().add(V(0, 0.174, 0)), 0.032, END_IRON, F.IRON)
    b.rod(eye.clone().add(V(0, 0.155, -0.095)), eye.clone().add(V(0, 0.155, 0.095)), 0.023, END_IRON, F.IRON)
    eyes.push(eye.clone().add(V(side * 0.036, 0.119, 0)))
    // The small timber breasthooks brace the pointed ends.
    for (const snow of [false, true]) {
      b.grid(10, 6, (s, t) => {
        const p = hull(end * (0.733 + 0.235 * s), 0.849, 1, -0.025)
        p.x *= 2 * t - 1
        const h = noise(p.x * 3, p.z * 3)
        if (snow) p.y += 0.048 * h - 0.028 * (1 - smooth(s * 6))
        b.vertex(p, snow ? SNOW : RIB, snow ? F.POWDER : F.OAK, p.x, p.z, 0.47 + 0.24 * h)
      })
    }
    const cross = hull(end * 0.733, 0.849, 1, -0.036)
    b.box(0, cross.y - 0.033, cross.z, 2 * cross.x, 0.069, 0.071, RIB, F.OAK)
  }

  // A fitted sole above the bilge keeps the water surface outside the
  // open boat. Its edges tuck underneath the curved topsides.
  b.grid(44, 1, (s, t) => {
    const p = atHeight((s * 2 - 1) * 0.992, 0.138, t ? 1 : -1, 0.017)
    b.vertex(p, TAR, F.OAK, p.x, p.z, 0.52)
  })
  for (let i = -3; i <= 3; i++) {
    const x = Math.abs(i * 0.158) + 0.075
    const near = endCut(x, 1),
      far = endCut(x, -1)
    b.box(i * 0.158, 0.156, (near + far) * 0.5, 0.15, 0.037, near - far, RIB, F.OAK, 0.46 + rng() * 0.17)
  }
  for (const [x, z] of [
    [-0.325, -1.034],
    [0.321, 1.362],
    [-0.081, 2.43],
  ]) {
    powder(
      b,
      x - 0.254,
      x + 0.254,
      z - 0.469,
      z + 0.469,
      0.17,
      (x, z) => 0.007 + 0.069 * noise(x * 4.4, z * 3.8),
      0.54,
    )
  }
  for (const z of [-1.74, 0.093, 1.883]) {
    const height = 0.464 + 0.029 * Math.abs(z)
    const outer = z + Math.sign(z) * 0.147
    let u = outer / half
    for (let k = 0; k < 3; k++) u *= outer / atHeight(u, height - 0.038, 1).z
    const x = atHeight(u, height - 0.038, 1, 0.023).x
    b.box(0, height, z, 2 * x, 0.076, 0.294, wash, F.OAK)
    b.box(0, (height + 0.16) / 2, z, 0.094, height - 0.16, 0.138, RIB)
    powder(b, -x, x, z - 0.147, z + 0.147, height + 0.038, (x, z) => 0.035 + noise(x * 3.3, z) * 0.045, 0.83)
  }
  const side = index ? -1 : 1
  oars(b, side)
  coiledLine(b, -side, index ? -0.94 : 0.84)
  return { batch: b, eyes }
}

const cleatSites = [
  [-1, -7.35],
  [-1, -2.12],
  [1, 2.37],
  [1, -3.12],
  [1, -7.91],
]

function pontoon(length: number, width: number) {
  const b = new Batch(),
    rng = randomStream(90527)
  const y = 0.42
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 0.094)
    b.box(x, 0.284, 0, 0.15, 0.211, length, RIB)
    for (let i = -3; i <= 3; i++) {
      b.box(x * 0.72, -0.061, i * 2.39, 0.612, 0.511, 2.182, 0x20211f)
      b.box(x, 0.18, i * 2.39, 0.184, 0.136, 0.12, END_IRON, F.IRON)
    }
  }
  const count = Math.ceil(length / 0.197),
    step = length / count
  for (let i = 0; i < count; i++) {
    b.box(
      0,
      y - 0.045 + rng() * 0.008,
      -length / 2 + (i + 0.5) * step,
      width,
      0.079,
      step - 0.013,
      0xb29469,
      F.TIMBER,
      0.73 + rng() * 0.29,
    )
  }
  powder(
    b,
    -width / 2,
    width / 2,
    -length / 2,
    length / 2,
    y,
    (x, z) => {
      const scour = smooth((noise(x * 1.24 + 56, z * 0.71) - 0.39) / 0.49)
      const rim = (0.023 + 0.058 * noise(x * 3.6, z * 2.41)) * Math.abs(x) ** 2.6
      return 0.002 + 0.054 * scour + rim + 0.019 * noise(x * 2.7, z * 2.18)
    },
    0.72,
  )
  const eyes = []
  for (const [side, z] of cleatSites) {
    const x = side * 0.927
    eyes.push(V(x, y + 0.18, z))
    b.box(x, y + 0.021, z, 0.142, 0.051, 0.298, END_IRON, F.IRON)
    b.rod(V(x, y, z), V(x, y + 0.24, z), 0.042, END_IRON, F.IRON)
    b.rod(V(x, y + 0.21, z - 0.13), V(x, y + 0.21, z + 0.13), 0.029, END_IRON, F.IRON)
  }
  return { batch: b, eyes }
}

export type FloatingBody = ReturnType<typeof makeFloat>

function makeFloat(berth: typeof pontoonSite, index: number, material: Material) {
  const { near, far, beam, name } = berth
  const dx = far[0] - near[0],
    dz = far[1] - near[1]
  const length = Math.hypot(dx, dz)
  const origin = V(near[0] + 0.5 * dx, 0, near[1] + 0.5 * dz)
  const yaw = Math.atan2(-dx, -dz)
  const dock = index === 2
  const { batch, eyes } = dock ? pontoon(length, beam) : boatGeometry(length, beam, index)
  const mesh = batch.mesh(name, material)

  function floatAt(time: number, sea: typeof seaLevel) {
    // Estimate heave, pitch and roll from a weighted least-squares plane
    // fitted to 15 samples across the waterplane. The end stations carry
    // less load than the fuller middle of a double-ended hull.
    const phase = index * 2.37
    const drift = dock ? 0 : 0.051 * Math.sin(time * 0.32 + phase)
    const angle = yaw + (dock ? 0 : 0.012 * Math.sin(0.27 * time + phase + 0.6))
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const px = origin.x + c * drift,
      pz = origin.z - s * drift
    let net = 0,
      weight = 0,
      mx = 0,
      mz = 0,
      ixx = 0,
      izz = 0
    for (let i = -2; i <= 2; i++) {
      const w = dock ? 1 : 1 - i * i * 0.116
      for (let j = -1; j <= 1; j++) {
        const x = j * beam * w * 0.348,
          z = i * length * 0.173
        const h = sea(px + x * c + z * s, pz + z * c - x * s, time)
        weight += w
        net += w * h
        mx += w * h * x
        mz += w * h * z
        ixx += w * x * x
        izz += w * z * z
      }
    }
    mesh.position.set(px, net / weight, pz)
    mesh.rotation.set(-Math.atan(mz / izz), angle, Math.atan(mx / ixx), 'YXZ')
    mesh.updateMatrix()
  }
  return { mesh, floatAt, length, beam, eyes }
}

export function makeFloats(material: Material) {
  return berths.map((berth, index) => makeFloat(berth, index, material))
}
