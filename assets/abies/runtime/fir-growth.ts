import { Vector3 } from 'three'

const tau = Math.PI * 2,
  Y = new Vector3(0, 1, 0)
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const mix = (x: number, y: number, t: number) => x + (y - x) * t

export function sequence(seed: number) {
  let state = seed | 0
  return () => {
    let i = (state = (state + 0x6d2b79f5) | 0)
    i = Math.imul(i ^ (i >>> 15), i | 1)
    i ^= i + Math.imul(i ^ (i >>> 7), i | 61)
    return ((i ^ (i >>> 14)) >>> 0) / 4294967296
  }
}

// Nominal whorl heights. Each bearing has a different origin height, length,
// roll and terminal angle. Interwhorl branches carry shorter, shaded shoots.
export interface Strand {
  order: number
  points: Vector3[]
  radii: number[]
  tint: number
  phase: number
  collar?: boolean
}
interface Branch {
  whorl: number
  branch: number
  reachMax: number
}
interface SecondaryNode {
  curve: Strand
  i: number
  parent: Branch
  reach: number
}
export interface Fork {
  id: number
  whorl: number
  branch: number
  position: Vector3
  tangent: Vector3
  radial: Vector3
  radius: number
  reach: number
}

const levels = [0.564, 0.711, 0.847, 1.015, 1.146, 1.309, 1.462, 1.619, 1.766, 1.91, 2.048, 2.151]
const counts = [10, 9, 9, 8, 9, 8, 8, 7, 7, 6, 5, 4]

export function growFir(seed: number) {
  const random = sequence(seed)
  const rand = (lo: number, hi: number) => mix(lo, hi, random())
  const curves: Strand[] = [],
    forks: Fork[] = [],
    secondaryNodes: SecondaryNode[] = []
  let branch = 0
  const bias = rand(0, tau),
    lean = rand(0, tau)
  function trunk(y: number) {
    const h = (y - 0.22) / 2.08,
      scale = Math.sin(Math.PI * h)
    return new Vector3(0.008 * scale * Math.sin(h * 6 + lean), y, 0.006 * scale * Math.cos(h * 9 + lean))
  }
  function strand(order: number, origin: Vector3, tint: number) {
    const s: Strand = { order, points: [origin], radii: [], tint, phase: random() }
    curves.push(s)
    return s
  }
  const leader = strand(0, trunk(0.22), 1)
  for (let i = 0; i <= 58; i++) {
    const t = i / 58
    if (i) leader.points.push(trunk(0.22 + 2.08 * t))
    leader.radii.push(0.0025 + 0.031 * (1 - t) ** 0.88 + 0.008 * Math.exp(-t * 23))
  }

  function twig(s: Strand, i: number, side: number, light: number) {
    const p = s.points,
      origin = p[i]
    const axis = p[i + 1]
      .clone()
      .sub(p[i - 1])
      .normalize()
    const len = origin.distanceTo(p[p.length - 1])
    const span = Math.min(0.085, 0.011 + len * rand(0.4, 0.69)) * rand(0.64, 1.19)
    const yaw = rand(0.48, 1.03) * side
    const dir = axis.applyAxisAngle(Y, yaw)
    dir.y = clamp(dir.y + rand(-0.39, 0.49), -0.58, 1.05)
    dir.normalize()
    const r = Math.min(s.radii[i] * 0.71, 0.00064 + 0.011 * span)
    const twig = strand(3, origin, light * rand(0.84, 1.16))
    twig.radii.push(r)
    const end = clamp(0.011 * rand(-0.5, 1.2), -0.18 * span, 0.18 * span)
    const steps = Math.max(1, Math.round(span / 0.042))
    for (let j = 1; j <= steps; j++) {
      const v = j / steps
      const point = origin.clone().addScaledVector(dir, span * v)
      point.y += end * v * v
      twig.points.push(point)
      twig.radii.push(mix(r, 0.00048, v))
    }
  }

  function forkAt(curve: Strand, i: number, parent: Branch, id: number, reach: number) {
    const p = curve.points[i]
    return {
      id,
      whorl: parent.whorl,
      branch: parent.branch,
      position: p.clone(),
      tangent: curve.points[i + 1]
        .clone()
        .sub(curve.points[i - 1])
        .normalize(),
      radial: new Vector3(p.x, 0, p.z).normalize(),
      radius: curve.radii[i],
      reach,
    }
  }

  function secondary(
    main: Strand,
    i: number,
    side: number,
    roll: number,
    span: number,
    light: number,
    parent: Branch,
  ) {
    const p = main.points,
      u = i / (p.length - 1)
    const origin = p[i]
    const primary = p[i + 1]
      .clone()
      .sub(p[i - 1])
      .normalize()
    const yaw = side * (rand(0.7, 1.2) - u * 0.24)
    const horizontal = primary.clone().applyAxisAngle(Y, yaw)
    horizontal.y = 0
    horizontal.normalize()
    const pitch = clamp(primary.y * 0.52 + roll * side + rand(-0.21, 0.29), -0.56, 0.78)
    const bend = rand(0.016, 0.18),
      curl = rand(-0.07, 0.17)
    const r0 = Math.min(main.radii[i] * 0.75, 0.00094 + span * 0.014)
    const n = Math.max(1, Math.round(span / rand(0.029, 0.043)))
    const s = strand(2, origin, light)
    s.radii.push(r0)
    for (let j = 1; j <= n; j++) {
      const t = j / n
      const q = origin.clone().addScaledVector(horizontal, span * t * (1 - bend * t))
      q.addScaledVector(primary, span * t * t * bend)
      q.y += span * t * (pitch + curl * t + 0.11 * t * t)
      s.points.push(q)
      s.radii.push(mix(r0, 0.00062, t))
    }
    let sign = random() < 0.5 ? -1 : 1
    for (let j = 1; j < n; j++) {
      const before = curves.length
      if (random() > 0.14) twig(s, j, sign, light)
      if (n >= 4 && random() < 0.2) twig(s, j, -sign, light)
      // Count a double split only once. Keep references until the lower
      // branch clearance pass has updated all shared junction positions.
      if (curves.length > before && s.radii[j] >= 0.00115) {
        const p = s.points[j],
          reach = Math.hypot(p.x, p.z) / parent.reachMax
        if (reach >= 0.58 && reach <= 0.91) secondaryNodes.push({ curve: s, i: j, parent, reach })
      }
      sign = -sign
    }
  }

  function primary(whorl: number, y: number, theta: number, short: boolean) {
    const h = clamp((y - 0.54) / 1.72, 0, 1)
    const origin = trunk(y),
      id = branch++
    const axis = new Vector3(Math.sin(theta), 0, Math.cos(theta))
    const cross = new Vector3(axis.z, 0, -axis.x)
    const ideal = 0.038 + 0.738 * (1 - h) ** 0.85
    const local = 1 + 0.041 * Math.cos(2 * theta + bias + h * 6) + 0.029 * Math.sin(3 * theta - 5 * h)
    const span = Math.min(0.745, ideal * local * (short ? rand(0.52, 0.81) : rand(0.83, 1.018)))
    const sag = rand(0.05, 0.17) * (1 - 0.55 * h)
    const tip = rand(0.032, 0.105)
    const climb = -0.094 + 0.45 * h + 0.2 * h * h + rand(-0.1, 0.1) + (short ? 0.07 : 0)
    const drift = rand(-0.124, 0.124),
      wobble = rand(-0.022, 0.022)
    const roll = rand(-0.23, 0.23)
    const points = Math.round(6 + span * 17)
    const r0 = 0.00215 + 0.0133 * span
    const light = rand(0.78, 1.16) * (short ? 0.86 : 1)
    const main = strand(1, origin, light)
    main.radii.push(r0)
    for (let i = 1; i <= points; i++) {
      const t = (i === points ? i : i + rand(-0.235, 0.235)) / points
      const q = origin.clone().addScaledVector(axis, span * t)
      q.addScaledVector(cross, span * t * (drift * (1 - t) + wobble * Math.sin(t * 6)))
      q.y += span * t * (climb - sag * (1 - t) + tip * t * t)
      q.y = Math.max(q.y, 0.468 + 0.004 * Math.sin(t * 6 + theta))
      main.points.push(q)
      main.radii.push(0.00092 + (r0 - 0.00092) * (1 - t) ** 0.84)
    }
    const last = main.points[points],
      reachMax = Math.hypot(last.x, last.z)
    const parent = { whorl, branch: id, reachMax }
    let side = random() < 0.5 ? -1 : 1
    for (let i = 2; i < points; i++) {
      const p = main.points[i],
        t = i / points
      const reach = Math.hypot(p.x, p.z) / reachMax
      const childSpan = span * Math.min(0.245 + t * 0.13, (1 - t) * 0.7 + 0.024) * rand(0.76, 1.24)
      if (childSpan < 0.013) continue
      secondary(main, i, side, roll, childSpan, light * rand(0.84, 1.07), parent)
      if (i >= 3 && i < points - 1 && random() < 0.18) {
        secondary(main, i, -side, roll, childSpan * rand(0.55, 1), light * rand(0.81, 1.03), parent)
      }
      if (reach >= 0.48 && reach <= 0.92) forks.push(forkAt(main, i, parent, forks.length, reach))
      side = -side
    }
  }

  for (let w = 0; w < levels.length; w++) {
    const n = counts[w],
      phase = bias + w * 2.4 + rand(-0.21, 0.21),
      step = tau / n
    for (let i = 0; i < n; i++) {
      const theta = phase + step * (i + rand(-0.18, 0.18))
      primary(w, levels[w] + rand(-0.029, 0.029), theta, false)
    }
    if (w === levels.length - 1) break
    const between = w < 9 ? 3 : 2
    for (let i = 0; i < between; i++) {
      primary(
        w,
        mix(levels[w], levels[w + 1], rand(0.34, 0.72)),
        phase + (tau * (i + rand(0.04, 0.42))) / between,
        true,
      )
    }
  }
  // Short shaded shoots growing directly from the leader soften the gap
  // between older, bare bough bases. They never become hanging points.
  for (let k = 0; k < 54; k++) {
    const y = 0.65 + ((k + rand(0.08, 0.92)) / 54) * 1.48
    const angle = k * 2.393 + rand(-0.48, 0.48)
    const dir = new Vector3(Math.cos(angle), rand(-0.29, 0.5), Math.sin(angle))
    const span = rand(0.1, 0.25) * Math.min(1, (2.31 - y) * 1.78)
    const origin = trunk(y)
    const shoot = strand(2, origin, rand(0.55, 0.88))
    const n = Math.max(2, Math.ceil(span / 0.04))
    for (let j = 0; j <= n; j++) {
      if (j) shoot.points.push(origin.clone().addScaledVector(dir, (span * j) / n))
      shoot.radii.push(mix(0.001 + span * 0.012, 0.0006, j / n))
    }
    for (let j = 1; j < n; j++) {
      twig(shoot, j, 1, 0.83)
      if (random() < 0.61) twig(shoot, j, -1, 0.84)
    }
  }
  // Keep fine growth off the planter, without a horizontal clipping plane
  // or a change to the load-bearing branches.
  for (const { order, points } of curves)
    if (order >= 2) {
      const limit = Math.min(0.481, points[0].y - 0.003)
      for (let j = 1; j < points.length; j++) {
        const p = points[j],
          d = p.y - limit
        if (d < 0.06) p.y = limit + Math.log1p(Math.exp(100 * d)) * 0.01
      }
    }
  const secondaryForks = secondaryNodes.map(({ curve, i, parent, reach }, j) =>
    forkAt(curve, i, parent, 10000 + j, reach),
  )
  // Retain a group of younger shoots underneath the load-bearing whorl.
  // Their high shoulders hug the boughs above before the tips turn down.
  const collarStart = curves.length
  for (let i = 0; i < 55; i++) {
    const outer = i < 16,
      fringe = i >= 16 && i < 29,
      inner = i >= 40
    const azimuth = bias + i * 2.39996 + rand(-0.14, 0.14) - (fringe ? 0.06 : 0)
    const span = outer
      ? rand(0.398, 0.465)
      : fringe
        ? rand(0.357, 0.412)
        : inner
          ? rand(0.19, 0.263)
          : rand(0.252, 0.342)
    const base = outer ? rand(0.547, 0.608) : inner ? rand(0.411, 0.484) : rand(0.518, 0.577)
    const end = outer
      ? rand(0.405, 0.465)
      : fringe
        ? rand(0.32, 0.344)
        : inner
          ? rand(0.32, 0.338)
          : rand(0.342, 0.368)
    const bow = outer
        ? rand(0.011, 0.074)
        : fringe
          ? rand(0.038, 0.113)
          : inner
            ? rand(-0.15, -0.092)
            : rand(-0.126, -0.064),
      curve = rand(-0.16, 0.16)
    const axis = new Vector3(Math.sin(azimuth), 0, Math.cos(azimuth))
    const side = new Vector3(axis.z, 0, -axis.x)
    const origin = trunk(base),
      tint = rand(0.8, 1.08)
    const shoot = strand(2, origin, tint)
    const n = Math.round(span / (outer ? 0.0507 : 0.048))
    for (let j = 0; j <= n; j++) {
      const t = j / n
      if (j) {
        const p = origin
          .clone()
          .addScaledVector(axis, span * t)
          .addScaledVector(side, curve * span * t * (1 - t))
        p.y = mix(base, end, t) + bow * t * (1 - t)
        // Allow the low tips to spill outside the braid, while the ones
        // over the woodwork retain room for the full width of the needles.
        const d = Math.hypot(p.x, p.z)
        const lip = clamp(Math.min((d - 0.214) / 0.05, (0.38 - d) / 0.042), 0, 1)
        const low = 0.311 + 0.023 * lip
        p.y = low + Math.log1p(Math.exp(142 * (p.y - low))) / 142
        shoot.points.push(p)
      }
      shoot.radii.push(mix(0.0016 + span * 0.013, 0.00065, t))
    }
    // A forked spray follows the final bend past the outer rim.
    if (fringe) {
      for (const sign of [-1, 1]) {
        const sprig = strand(3, shoot.points[n - 1], tint * 0.96)
        const tip = shoot.points[n]
          .clone()
          .addScaledVector(side, sign * rand(0.028, 0.042))
          .addScaledVector(axis, rand(-0.02, 0.009))
        tip.y = rand(0.322, 0.337)
        if (Math.hypot(tip.x, tip.z) < 0.357) tip.y += 0.012
        sprig.points.push(tip)
        sprig.radii.push(0.001, 0.00052)
      }
    }
    let sign = random() < 0.5 ? -1 : 1
    for (let j = 1; j < n; j++) {
      for (const side of random() < 0.33 ? [sign, -sign] : [sign]) {
        twig(shoot, j, side, tint)
        const child = curves.at(-1)!
        for (let k = 1; k < child.points.length; k++) {
          const p = child.points[k]
          const d = Math.hypot(p.x, p.z)
          const rim = clamp(Math.min((d - 0.186) / 0.067, (0.38 - d) / 0.042), 0, 1)
          const lo = 0.319 + 0.02 * rim
          p.y = lo + Math.log1p(Math.exp(92 * (p.y - lo))) / 92
        }
      }
      sign = -sign
    }
  }
  for (let k = collarStart; k < curves.length; k++) curves[k].collar = true
  return { curves, forks, secondaryForks }
}
