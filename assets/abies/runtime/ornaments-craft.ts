import type { OrnamentContext } from './ornaments.ts'
import { arc, at, lathe, PI, ribbon, TAU, tube, v } from './ornaments-geometry.ts'

export function makeStraw(c: OrnamentContext) {
  const { high, compact, range, point: p } = c
  const reed = c.part('straw'),
    cotton = c.part('cotton')
  c.setBody(
    v(range(-6, 6), range(-105, -96), range(74, 80)),
    range(-0.12, 0.1),
    range(-0.21, 0.21),
    range(-0.1, 0.1),
  )
  const size = range(67, 73)
  const straw = [0xe0b65d, 0xd6a750, 0xe5c27c, 0xc99747, 0xe6be6c, 0xe0b569, 0xf0ca78, 0xdcae54]
  const spoke = (i: number, r: number, x: number, z: number) => {
    const phi = (TAU * i) / 8,
      cs = Math.cos(phi),
      sn = Math.sin(phi)
    return p(sn * r + cs * x, cs * r - sn * x, z)
  }
  // A {8/3} star polygon crosses four times per strand. Successive crossings
  // have opposite heights. Each strip is flattened, with a raised central rib.
  for (let i = 0; i < 8; i++) {
    const phi = ((i + 1.5) * TAU) / 8
    const a = spoke(i, size, 0, 0),
      b = spoke(i + 3, size, 0, 0)
    const sine = Math.sin(phi),
      cosine = Math.cos(phi)
    const width = range(1.93, 2.42)
    ribbon(
      reed,
      high ? (compact ? 10 : 13) : 8,
      high && !compact ? 2 : 1,
      (t, u) => {
        const lift = 1.22 * Math.sin((t - 0.5) * 7.2 * PI) * Math.min(1, Math.sin(PI * t) * 1.78)
        const relief = lift + 0.46 * (1 - u * u) + 0.1 * Math.sin(7 * t + i) * u
        return at(a, b, t).add(p(sine * width * u, cosine * width * u, relief).sub(c.center))
      },
      straw[i],
      0.56,
      { repeatV: 4, trim: 0.72, shade: (_, u) => 0.8 + 0.21 * (1 - Math.abs(u)) },
    )
  }
  // Crossed backing stalks, staggered cuts and split fibres.
  for (let i = 0; i < 4; i++) {
    const radius = size + range(1.1, 4.3)
    const layer = -2.2 - i * 0.72
    ribbon(
      reed,
      high ? 5 : 3,
      1,
      (t, u) =>
        spoke(i, radius * (t * 2 - 1) + u * 0.87, 1.42 * u, layer + 0.42 * Math.cos(t * TAU) - 0.26 * u),
      straw[7 - i],
      0.68,
      { repeatV: 4, trim: 0.75 },
    )
    for (const s of [-1, 1]) {
      tube(
        reed,
        arc(high ? 4 : 2, (t) =>
          spoke(
            i,
            (radius - 3.7) * (t * 2 - 1),
            s * (2.26 + 0.37 * Math.sin(t * PI)),
            layer - 0.26 * Math.sin(PI * t),
          ),
        ),
        0.72,
        straw[i + 3],
        high ? 5 : 4,
        { stretch: 33, cap: true },
      )
    }
  }
  const red = 0x842d25
  // Each point is lashed to its backing rib; the inner octagonal web ties
  // neighbouring ribs together on alternating sides of the weave.
  for (let i = 0; i < 8; i++) {
    const r = size - 10.8
    const turns = high ? 1.7 : 1.12
    tube(
      cotton,
      arc(high ? (compact ? 11 : 15) : 8, (t) => {
        const a = t * TAU * turns + 0.22
        return spoke(i, r + (t - 0.5) * 2.15, 6.8 * Math.sin(a), -1.85 + 3.65 * Math.cos(a))
      }),
      0.76,
      i % 2 ? 0xab4329 : red,
      high ? 4 : 3,
      { stretch: 13 },
    )
    const q = spoke(i, 19.4, 0, 1.33),
      mid = spoke(i + 0.5, 13.9, 0, -1.73)
    tube(cotton, [q, mid, spoke(i + 1, 19.4, 0, 1.33)], 0.81, red, 4, { stretch: 11 })
    tube(
      cotton,
      [
        q,
        spoke(i, 11, 0, 1.32),
        spoke(i, 7, 0, 2.7),
        spoke(i + 0.5, 6.4, 0, -4.8),
        spoke(i + 1, 13, 0, -5.35),
        spoke(i + 1, 19.4, 0, 1.33),
      ],
      0.49,
      0xa54c29,
      high ? 4 : 3,
      { stretch: 13 },
    )
    tube(cotton, [spoke(i, 18.8, 0, 0.76), spoke(i + 1, 18.8, 0, 0.76)], 0.54, 0xb35835, 4, { stretch: 11 })
  }
  for (const [r, z, c0] of [
    [9.6, 0.75, red],
    [6.8, 1.46, 0xc27342],
  ]) {
    tube(
      cotton,
      arc(high ? 16 : 9, (t) => spoke(8 * t, r, 0, z + 0.29 * Math.sin(t * 8 * TAU))),
      1.17,
      c0,
      high ? 5 : 4,
      { stretch: 13 },
    )
  }
  c.hang(spoke(0, size - 10.3, 0, -1.1))
}

export function makeBell(c: OrnamentContext) {
  const { high, compact, range, point: p } = c
  const metal = c.part('brass')
  const gold = range(0, 1) > 0.5 ? 0xd3a052 : 0xcd9546
  c.setBody(
    v(range(-5, 5), range(-81, -73), range(68, 75)),
    range(-0.38, -0.2),
    range(-0.22, 0.22),
    range(-0.18, 0.18),
  )
  // Closed cast shell, rolled mouth and recessed sound chamber. Separate
  // highlight bands come from changes of curvature, not painted reflections.
  const profile = [
    [30, 0.18, 0.59],
    [30, 5.6, 0.8],
    [29.3, 7.8, 0.65],
    [28.6, 7.9, 0.7],
    [28.3, 7.4, 0.48],
    [27.6, 10.2, 0.89],
    [26, 13.5, 1],
    [23.5, 16.7, 1.04],
    [20.2, 18.3, 1],
    [16, 18.8, 0.95],
    [15.5, 19.2, 0.68],
    [14.5, 19.3, 0.97],
    [14, 18.85, 0.61],
    [9, 18.94, 0.97],
    [1, 19.73, 1],
    [-6, 21.25, 1],
    [-11.5, 23.5, 1],
    [-13, 24.2, 0.7],
    [-13.55, 24.94, 1.03],
    [-14.5, 25.23, 0.94],
    [-14.88, 24.95, 0.59],
    [-17, 26.38, 0.91],
    [-19, 28.12, 1.05],
    [-20, 28.92, 1.06],
    [-21.26, 29.08, 0.97],
    [-22.3, 28.45, 0.84],
    [-22.6, 27.42, 0.69],
    [-22.3, 26.78, 0.66],
    [-21.5, 26.31, 0.67],
    [-17.2, 23.55, 0.57],
    [-12, 20.86, 0.42],
    [-3, 18.28, 0.38],
    [11, 16.9, 0.28],
    [20, 16, 0.24],
    [24.1, 11.1, 0.21],
    [26, 5.2, 0.19],
    [26, 0.18, 0.16],
  ]
  const keep = new Set([
    0, 1, 3, 5, 6, 7, 9, 10, 11, 12, 14, 16, 17, 19, 20, 22, 24, 25, 26, 28, 30, 32, 34, 36,
  ])
  lathe(
    metal,
    high ? profile : profile.filter((_, i) => keep.has(i)),
    high ? (compact ? 28 : 36) : 23,
    p,
    gold,
    (r, y, a, t) => [
      r * (1 + 0.006 * Math.sin(3 * a + 0.08 * y) + 0.002 * Math.sin(7 * a)),
      y + 0.085 * Math.cos(4 * a),
      1 + 0.042 * Math.sin(5 * a + 13 * t) + 0.034 * Math.sin(a * 11 - 2 * t),
    ],
  )
  const crown = arc(high ? 21 : 12, (t) => p(5.2 * Math.sin(TAU * t), 34.1 + 5.2 * Math.cos(TAU * t), 0))
  tube(metal, crown, 1.58, gold, high ? 7 : 5, { stretch: 30 })
  tube(metal, [p(0, 27, 0), p(0, 18, 0), p(1, -8, -4.1), p(1, -28, -6)], 1.43, 0x895834, high ? 8 : 5, {
    stretch: 34,
  })
  const clapper = arc(high ? 10 : 7, (t) => {
    const a = 0.028 + (PI - 0.056) * t
    return [-27 + 6.63 * Math.cos(a), 5.98 * Math.sin(a), 0.64 + 0.35 * t]
  })
  lathe(metal, clapper, high ? 15 : 10, (x, y, z) => p(x + 1, y, z - 6), 0xb88340)
  c.hang(p(0, 38, 0.15))
}

export function makeBow(c: OrnamentContext) {
  const { high, compact, range, point: p } = c
  const pile = c.part('velvet')
  const dye = range(0, 1) < 0.47 ? 0x73182c : 0x791c33
  c.setBody(
    v(range(-8, 8), range(-70, -60), range(45, 53)),
    range(-0.14, 0.02),
    range(-0.24, 0.24),
    range(-0.14, 0.14),
  )
  const width = range(17, 20)
  const opts = {
    trim: 1.05,
    repeatU: 1,
    repeatV: 3.5,
    shade: (t: number, u: number) =>
      0.91 + 0.068 * Math.sin(t * TAU * 2 + 0.63 * u) + 0.075 * Math.abs(u) ** 4,
  }
  const cols = high ? (compact ? 8 : 10) : 6
  for (const sign of [-1, 1]) {
    const radius = range(67, 76),
      lift = range(4.1, 11.4),
      folded = range(0.7, 1.2),
      phase = range(-0.5, 0.5)
    // A continuous velvet path goes out on the front, folds around the lip,
    // then comes back behind the cinch. The loop is genuinely open at its ends.
    ribbon(
      pile,
      high ? (compact ? 18 : 22) : 13,
      cols,
      (t, u) => {
        const arc = Math.sin(PI * t),
          turn = Math.cos(PI * t)
        const bulge = arc ** 0.74,
          spread = 0.24 + 0.76 * arc ** 0.58
        const pinch = folded * (4.2 - 2.81 * bulge) * Math.sin(u * 5.2 + phase + 0.84 * t)
        const x = sign * (3.3 + radius * bulge + 3.9 * u * arc + 0.8 * turn * u * u)
        const y = lift * bulge + 8.6 * turn * arc + u * width * spread + 1.1 * u * u * arc
        const z = 16.5 * Math.sin(TAU * t) + 6.3 * turn + 4 * arc + pinch + arc * (1.66 * u * u - 2.8 * u)
        return p(x, y, z)
      },
      dye,
      1.17,
      opts,
    )

    const tail = range(92, 115) + (sign > 0 ? 4 : -4),
      splay = range(26, 39),
      roll = range(-0.76, 0.43)
    // A cut V removes fabric from the middle of the end, without collapsing a
    // row of triangles. A slow twist makes the two selvages catch different light.
    ribbon(
      pile,
      high ? (compact ? 13 : 16) : 10,
      cols,
      (t, u) => {
        const s = Math.sin(t * PI),
          bend = Math.sin(t * TAU + phase)
        const notch = Math.max(0, (t - 0.61) / 0.39) * (1 - Math.abs(u)) * 16.5
        const twist = roll * t + 0.44 * bend + 0.18 * sign
        const span = width * (0.47 + 0.48 * Math.min(1, t * 3.7))
        const dx = u * span * Math.cos(twist)
        const x = sign * (4 + splay * t + 12 * s + dx + 1.8 * bend)
        const y = -4 - tail * t + notch - dx * (0.38 - 0.34 * t) + 2.4 * u * t
        const z =
          -6.8 +
          13.4 * t +
          6.4 * bend -
          2.2 * s +
          u * span * Math.sin(twist) +
          (3.5 - 2.05 * t) * Math.cos(4.36 * u + phase + t * 2.4)
        return p(x, y, z)
      },
      dye,
      1.17,
      { ...opts, repeatV: 2.6 },
    )
  }
  // A separate wrap closes around all four roots of the ribbon.
  ribbon(
    pile,
    high ? 18 : 12,
    high ? 7 : 4,
    (t, u) => {
      const phi = t * TAU
      const pinch = 1.1 * Math.sin(4.7 * u + Math.sin(phi)) + 0.82 * u * u
      return p(
        10.9 * u + 1.6 * Math.cos(phi),
        0.6 + (13.5 + pinch) * Math.sin(phi),
        0.4 + (15.1 + pinch) * Math.cos(phi),
      )
    },
    dye,
    1.34,
    { ...opts, closed: true, repeatV: 2, repeatU: 1 },
  )
  c.hang(p(0, 11, -5.9), true)
}
