import type { Color, Vector3 } from 'three'
import type { OrnamentContext } from './ornaments.ts'
import {
  type Batch,
  arc,
  at,
  frame,
  lathe,
  lerp,
  PI,
  ribbon,
  TAU,
  tint,
  tube,
  v,
  winding,
} from './ornaments-geometry.ts'

const GOLDEN = PI * (3 - Math.sqrt(5))

// A small branching winterberry spray. Pedicels run right into the bottom of
// each fruit. The opposite pole is indented around a persistent dark stigma.
export function makeBerry(c: OrnamentContext) {
  const { high, compact, range } = c
  const bark = c.part('twig'),
    fruit = c.part('berry')
  const side = range(-7, 7),
    arch = range(-6, 5),
    turn = range(-0.26, 0.26)
  const fork = v(0.3 * side, 19 + arch, 38)
  const left = v(-13 + side, 29 + arch, 53),
    right = v(15 + side, 31 + arch, 55),
    top = v(1 + side, 44 + arch, 57)
  c.setBody(v(side, 44 + arch, 74))
  tube(
    bark,
    [v(0, -1, -2), v(3, 7, 21), fork, at(fork, top, 0.31).add(v(1, 1, 2)), top],
    (t) => 1.83 - 0.87 * t,
    0x69422a,
    high ? 7 : 5,
    { stretch: 21, cap: true },
  )
  for (const b of [left, right])
    tube(bark, [fork, at(fork, b, 0.54).add(v(0, 3, 0)), b], (t) => 1.21 - 0.36 * t, 0x76422c, high ? 5 : 4, {
      stretch: 19,
    })
  const berries: [Vector3, number, number, number][] = [
    [left, -33, 40, 63],
    [left, -24, 24, 80],
    [left, -16, 56, 78],
    [right, 33, 39, 69],
    [right, 23, 58, 81],
    [right, 16, 30, 89],
    [top, 3, 71, 69],
    [fork, -4, 40, 95],
    [top, 2, 56, 92],
  ]
  const skin = [0x791923, 0x671223, 0x8b2130, 0x751a25, 0x8c1a2a]
  for (const [base, x, y, z] of berries) {
    const r = range(6.32, 8.31),
      flatten = range(0.89, 1.04)
    const center = v(
      side + x + range(-2, 2) - turn * (y - 41),
      arch + y + range(-2, 2) + turn * x,
      z + range(-3, 3),
    )
    const axis = center
      .clone()
      .sub(base)
      .normalize()
      .add(v(0.015, -0.17, 0.23))
      .normalize()
    const [a, b] = frame(axis, v(1, 0, 0))
    b.negate()
    const p = (i: number, j: number, k: number) =>
      center.clone().addScaledVector(a, i).addScaledVector(axis, j).addScaledVector(b, k)
    const basePoint = p(0, -r * flatten * 0.86, 0)
    tube(
      bark,
      arc(high ? 5 : 3, (t) =>
        at(base, basePoint, t).addScaledVector(v(1.4 * turn, 2, -1.18), Math.sin(PI * t)),
      ),
      (t) => 0.95 - 0.37 * t,
      0x7a432d,
      high ? 5 : 4,
      { stretch: 17 },
    )
    const color = skin[Math.floor(range(0, skin.length))]
    const profile = arc(high ? (compact ? 8 : 10) : 7, (t) => {
      const phi = 0.041 + (PI - 0.082) * t
      const dimple = 0.115 * Math.exp(-t * t * 45)
      return [r * flatten * (Math.cos(phi) - dimple), r * Math.sin(phi), 0.82 + 0.18 * Math.sin(PI * t)]
    })
    lathe(fruit, profile, high ? (compact ? 12 : 16) : 10, p, color, (rad, h, theta, t) => [
      rad * (1 + 0.023 * Math.cos(4 * theta) + 0.016 * Math.sin(3 * theta)),
      h + 0.074 * Math.cos(theta * 5),
      0.95 + 0.065 * Math.cos(theta * 3 + 2 * t),
    ])
    const pole = r * flatten * 0.9
    const seed = tint(0x351d18)
    const dot = bark.vertex(p(0, pole + 0.54, 0), seed, 0.5, 0.5, 0.63)
    const floor = bark.vertex(p(0, pole - 0.94, 0), seed, 0.5, 0.5, 0.52)
    const ring = arc(10, (t, i) => {
      const lip = i % 2 ? 1.51 : 0.82
      return bark.vertex(
        p(lip * Math.cos(TAU * t), pole + (i % 2 ? 0.47 : 0.29), lip * Math.sin(TAU * t)),
        seed,
        0.5 + 0.48 * Math.cos(TAU * t),
        0.5 + 0.48 * Math.sin(TAU * t),
        i % 2 ? 1.37 : 0.88,
      )
    })
    for (let i = 0; i < 10; i++) bark.index.push(dot, ring[i + 1], ring[i], floor, ring[i], ring[i + 1])
  }
}

// Overlapping, outward-curving scales arranged as opposing Fibonacci spirals.
export function makeCone(c: OrnamentContext) {
  const { high, compact, range, point: p } = c
  const wood = c.part('cone'),
    stem = c.part('twig')
  const height = range(78, 92),
    girth = range(22, 26.8)
  c.setBody(
    v(range(-8, 8), range(-88, -80), range(42, 51)),
    range(-0.25, 0.18),
    range(-0.55, 0.55),
    range(-0.21, 0.21),
  )
  const profile = (t: number) => Math.max(0.01, Math.sin(PI * (0.018 + 0.964 * t) ** 0.81)) ** 0.72
  const core = arc(high ? 11 : 8, (t) => [
    height * (0.5 - t),
    1.7 + girth * 0.54 * profile(t),
    0.54 + 0.27 * t,
  ])
  lathe(wood, core, high ? 12 : 8, p, 0x5c3721)
  tube(
    stem,
    [p(0, height * 0.42, 0), p(0, height * 0.52, 1), p(-1, height * 0.592, 2.5)],
    (t) => 2.97 - 1.51 * t,
    0x5f3e2a,
    high ? 7 : 5,
    { stretch: 14, cap: true },
  )
  const count = high ? (compact ? 63 : 73) : 57
  const phase = range(0, TAU)
  const shades = [0x915c39, 0xa77550, 0x91603b, 0x955c38, 0xb78054, 0x9a633b, 0x8a5330]
  for (let i = 0; i < count; i++) {
    const f = (i + 0.5) / count
    const theta = phase + i * GOLDEN + range(-0.041, 0.041),
      co = Math.cos(theta),
      si = Math.sin(theta)
    const breadth = profile(f),
      radius = 2.9 + girth * breadth * range(0.95, 1.056)
    const width = (3.1 + 6.6 * breadth) * range(0.9, 1.1) * (high ? 1 : 1.1)
    const length = (6.6 + 9.4 * breadth) * range(0.94, 1.13)
    const y = height * (0.5 - f),
      curl = range(1.85, 3.25)
    const tintIndex = Math.floor(range(0, shades.length))
    const lean = range(-0.17, 0.17),
      flare = range(0.35, 1.31),
      boss = range(0.54, 1.54)
    const root = Math.max(0.018, f - (length * 0.49) / height)
    const base = 1.18 + 0.36 * girth * profile(root)
    const endY = y - 0.57 * length
    ribbon(
      wood,
      high && !compact ? 4 : 3,
      high ? 4 : 3,
      (step, u) => {
        const t = step + 0.074 * Math.sin(PI * step)
        const tight = 1 - u * u
        const h =
          lerp(height * (0.5 - root), endY, t) +
          t * t * (2.93 * u * u - flare * tight + lean * 5 * u) +
          0.49 * Math.sin(7 * u + theta) * t
        const edge = width * u * (0.23 + 0.58 * t + 0.38 * Math.sin(PI * t)) + lean * t * width
        const umbo = boss * Math.exp(-72 * (t - 0.804) ** 2 - 9 * (u - lean) ** 2)
        const rad =
          lerp(base, radius, t) +
          t * t * (curl * tight - 1.19 * u * u) +
          0.46 * Math.sin(PI * t) +
          0.48 * Math.cos(7 * u + theta) * t +
          umbo
        return p(si * rad + co * edge, h, co * rad - si * edge)
      },
      shades[tintIndex],
      (t, u) => 0.64 + t * (0.61 + 0.69 * (1 - u * u) + lean * u),
      { trim: 0.65, shade: (t, u) => 0.4 + 0.57 * t + 0.32 * t * (1 - u * u) },
    )
  }
  winding(stem, p(-0.6, height * 0.56, 1.6), p(0, 1, 0).sub(c.center), 2.25, 1.6, 0.56, 0x8f6646, c.high)
  c.hang(p(-0.6, height * 0.56, 1.6))
}

function floret(
  batch: Batch,
  start: Vector3,
  tip: Vector3,
  width: number,
  side: Vector3,
  curve: Vector3,
  c0: Color,
  c1: Color,
  awns: number,
) {
  const origin = batch.vertex(start, c0, 0.5, 0, 0.77)
  const stem = at(start, tip, 0.39).addScaledVector(curve, 0.38)
  const a = batch.vertex(stem.clone().addScaledVector(side, -width), c0, 0, 0.4)
  const b = batch.vertex(stem.clone().addScaledVector(side, width), c1, 1, 0.4)
  const r = batch.vertex(stem.clone().addScaledVector(curve, 0.27), c1, 0.5, 0.4)
  const end = batch.vertex(tip, c1, 0.5, 1)
  batch.index.push(origin, b, r, origin, r, a, r, b, end, r, end, a)
  for (let i = 0; i < awns; i++) {
    const sign = i === 0 ? 1 : -1
    const offset = at(stem, tip, 0.12 + 0.19 * i)
    const aim = at(stem, tip, 1.58 + 0.34 * i)
      .addScaledVector(side, sign * 0.93)
      .addScaledVector(curve, 0.81)
    const q = batch.vertex(offset, c1, 0.5, 0)
    batch.vertex(offset.clone().addScaledVector(side, 0.31), c1, 1, 0)
    batch.vertex(aim, c1, 0.5, 1)
    batch.index.push(q, q + 1, q + 2)
  }
}

// Dry silvergrass has branching air-filled panicles. Spikelets grow in groups
// along fine branchlets; an awn extends past each pale, folded glume.
export function makeGrass(c: OrnamentContext) {
  const { high, compact, range } = c
  const panicles = c.part('grass'),
    cotton = c.part('cotton'),
    down = c.part('floss')
  const gold = tint(0xc09a61),
    straw = tint(0xdbc08c),
    floss = tint(0xead7af)
  const jitter = range(-31, 31),
    lean = c.site.lean ?? jitter,
    rise = range(170, 190)
  c.setBody(v(0.66 * lean, 0.74 * rise, 93))
  const stalks = [
    [-1, 0.91, 0],
    [1, 0.86, 1],
    [0, 1.06, 2],
  ]
  const phase = range(0.1, TAU)
  for (const [sign, scale, i] of stalks) {
    const swing = 10 * Math.sin(phase + i),
      bend = 7 * Math.cos(phase - i)
    const stem = (t: number) =>
      v(
        (sign * 33 + lean) * t ** 1.51 + swing * t * (1 - t) * 3.6,
        rise * scale * (1.18 * t - 0.18 * t * t) + bend * Math.sin(t * PI),
        (117 + (i === 2 ? -6 : 13)) * t + 12 * Math.sin(t * TAU + phase) * t,
      )
    tube(panicles, arc(high ? 12 : 9, stem), (t) => 1.14 - 0.92 * t, 0xbc9355, high ? 5 : 4, { stretch: 42 })
    const n = high ? (compact ? 17 : 20) : 12
    for (let j = 0; j < n; j++) {
      const q = (j + 0.24) / n,
        t = 0.43 + 0.54 * q
      const axis = stem(t + 0.013)
        .sub(stem(t - 0.013))
        .normalize()
      const [sx, sz] = frame(axis, v(1, 0, 0))
      const phi = phase * 2 + j * GOLDEN + i * 1.29 + range(-0.18, 0.18)
      const side = sx.clone().multiplyScalar(Math.cos(phi)).addScaledVector(sz, Math.sin(phi))
      const normal = v().crossVectors(axis, side).normalize()
      const radius = (0.21 + 0.79 * Math.sin(PI * q) ** 0.65) * (1 - 0.39 * q) * range(10, 17)
      const length = range(13, 23) * (1 - 0.47 * q)
      const base = stem(t)
      const twig = (u: number) =>
        base
          .clone()
          .addScaledVector(axis, length * u)
          .addScaledVector(side, radius * (1.44 * u - 0.44 * u * u))
          .addScaledVector(normal, 1.68 * u * u * Math.sin(phi))
      tube(panicles, arc(2, twig), (u) => 0.39 - 0.23 * u, gold, 3, { stretch: 9 })
      // Only the hair layer uses coverage. Rigid husks, stems and the long awns
      // stay fully geometric when viewed edge-on or without multisampling.
      const origin = twig(0.11),
        fw = twig(0.92)
          .sub(origin)
          .addScaledVector(axis, 18 + 7 * q)
      const cross = normal
        .clone()
        .multiplyScalar(13.8 - 4.2 * q)
        .addScaledVector(side, 3.7 * Math.sin(2 * phi))
      down.grid(1, high ? 2 : 1, (u, f) => {
        const position = origin
          .clone()
          .addScaledVector(fw, f)
          .addScaledVector(cross, 2 * u - 1)
          .addScaledVector(side, 2.15 * Math.sin(f * PI))
        down.vertex(position, floss, u, f, 1.11 + 0.09 * f)
      })
      const spikelets = high ? (compact ? 7 : 8) : 6
      for (let k = 0; k < spikelets; k++) {
        const s = (k + 0.34) / spikelets,
          a = phi + GOLDEN * k + range(-0.18, 0.18)
        const drift = sx.clone().multiplyScalar(Math.cos(a)).addScaledVector(sz, Math.sin(a))
        const base = twig(s)
        const end = base
          .clone()
          .addScaledVector(axis, range(7, 13.5))
          .addScaledVector(side, range(0.6, 3.9))
          .addScaledVector(drift, range(1.8, 6.2))
        const w = v().crossVectors(drift, axis).normalize()
        floret(
          panicles,
          base,
          end,
          range(0.44, 0.86),
          w,
          drift,
          k % 3 ? straw : gold,
          k % 4 ? floss : straw,
          high ? 2 : 1,
        )
      }
    }
    if (sign) {
      const root = stem(0.17)
      ribbon(
        panicles,
        high ? 9 : 6,
        2,
        (t, u) =>
          root
            .clone()
            .add(
              v(
                sign * 42 * t ** 1.33 + u * (1 - t) * 2.5,
                63 * t - (49 + sign * 6) * t * t + u * (2.5 - 2.4 * t),
                41 * t + u * u * (1 - t) * 1.72 + Math.sin(5 * t) * sign * u * (1 - t) * 3,
              ),
            ),
        0xbc9958,
        0.29,
        { trim: 0.74, shade: (_, u) => 1 - 0.13 * Math.abs(u) },
      )
    }
  }
  winding(cotton, v(0.006 * lean, 6.6, 4.1), v(0.12, 1, 0.66), 3.7, 1.6, 0.78, 0xb89962, c.high)
}
