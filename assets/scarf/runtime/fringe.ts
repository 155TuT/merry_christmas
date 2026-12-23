import { Color, Vector3 } from 'three'
import { randomSequence, yarnBatch } from './yarn.ts'
import type { YarnColors } from './wool.ts'
import { DEFAULT_NECK_Y, torsoRadii, type Drape, type DrapePose, type VectorInput } from './drape.ts'

const GROUPS = 15,
  LENGTH = 0.07,
  SECTIONS = 7
const vec = () => new Vector3()
const chain = (n: number) => Array.from({ length: n }, vec)
const DOWN = new Vector3(0, -1, 0)

// Each knot owns an inextensible centreline with damped Verlet dynamics. Individual
// twisted plies share that centreline but have different radii, lengths and curl.
export function createFringe(drape: Drape, fine = true, colors: YarnColors = {}) {
  const r = randomSequence(20261225)
  const plies = fine ? 8 : 5
  const steps = fine ? 14 : 7
  const batch = yarnBatch(2 * GROUPS * plies, steps + 1, fine ? 7 : 5, 13)
  const knots = yarnBatch(2 * GROUPS * 2, 13, fine ? 7 : 5, 4)
  const yarn = new Color(colors.s ?? '#d48a4e'),
    binding = new Color(colors.b ?? '#924826')
  const bodies = [new Vector3(-0.31, DEFAULT_NECK_Y, 0), new Vector3(0.31, DEFAULT_NECK_Y, 0)]
  const radiiAt: number[] = []
  const groups = Array.from({ length: 2 * GROUPS }, (_, j) => ({
    u: ((j % GROUPS) + 0.5) / GROUPS,
    v: j >= GROUPS ? 1 : 0,
    h: LENGTH / SECTIONS,
    frame: { position: vec(), normal: vec(), across: vec(), along: vec() },
    anchor: vec(),
    tangent: vec(),
    old: chain(SECTIONS + 1),
    p: chain(SECTIONS + 1),
    pull: 0.95 + r() * 0.13,
    sway: r() * 6.28,
    knot: yarn
      .clone()
      .lerp(binding, 0.31)
      .multiplyScalar(0.7 + 0.38 * r()),
    threads: Array.from({ length: plies }, (_, q) => {
      const radius = (fine ? 0.00099 : 0.00125) * (0.84 + 0.35 * r())
      return {
        angle: (q * Math.PI * 2) / plies + r() * 0.28,
        twist: 1.45 + r() * 1.9,
        shift: r() * 6.28,
        length: 0.93 + r() * 0.07,
        tint: yarn
          .clone()
          .lerp(binding, r() * 0.38)
          .multiplyScalar(0.78 + r() * 0.44),
        radii: Array.from(
          { length: steps + 1 },
          (_, k) => radius * (k === steps ? 0.22 : 1 - (0.13 * k) / steps + r() * 0.14),
        ),
      }
    }),
  }))
  type Tassel = (typeof groups)[number]
  const temp = vec(),
    delta = vec(),
    force = vec(),
    axis = vec(),
    right = vec(),
    forward = vec()
  const pts = chain(steps + 1),
    loops = chain(13),
    radii = Array(13).fill(0.00109)
  const wind = vec()
  let elapsed = 0,
    init = true
  // Unilateral constraint on the same body envelope used by the fabric.
  // Use a padded ellipse so the individual outer plies also clear the coat.
  function constrain(g: Tassel, i: number, exact = false) {
    const point = g.p[i],
      body = bodies[g.v]
    const [rx, rz] = torsoRadii(point.y - body.y + DEFAULT_NECK_Y, radiiAt)
    const pad = 0.0049 + (0.0031 * i) / SECTIONS
    const s = (point.x - body.x) / (rx + pad)
    if (Math.abs(s) >= 1) return
    const zmin = body.z + (rz + pad) * Math.sqrt(1 - s * s)
    if (point.z >= zmin) return
    if (!exact) {
      point.z = zmin
      return
    }
    const previous = g.p[i - 1]
    const dz = Math.min(g.h * 0.98, zmin - previous.z)
    const normXY = Math.hypot(point.x - previous.x, point.y - previous.y)
    if (normXY < 1e-7) {
      point.x = previous.x
      point.y = previous.y - Math.sqrt(g.h * g.h - dz * dz)
    } else {
      const sxy = Math.sqrt(g.h * g.h - dz * dz) / normXY
      point.x = previous.x + (point.x - previous.x) * sxy
      point.y = previous.y + (point.y - previous.y) * sxy
    }
    point.z = previous.z + dz
  }
  function advance(g: Tassel, dt: number) {
    const { p, old, h, tangent, anchor } = g
    const drag = Math.exp(-6.7 * dt)
    force.copy(wind).multiplyScalar(g.pull * (2.9 + 0.52 * Math.sin(elapsed * 6.5 + g.sway)))
    force.y -= 9.81
    for (let i = 1; i <= SECTIONS; i++) {
      temp.copy(p[i])
      p[i].addScaledVector(delta.subVectors(p[i], old[i]), drag).addScaledVector(force, dt * dt)
      old[i].copy(temp)
    }
    // Apply a short clamped segment inside the knot, then project all link lengths.
    p[0].copy(anchor)
    p[1].copy(anchor).addScaledVector(tangent, h)
    constrain(g, 1, true)
    for (let n = 0; n < 6; n++) {
      for (let j = 1; j < SECTIONS; j++) {
        delta.subVectors(p[j + 1], p[j])
        const error = 1 - h / Math.max(1e-7, delta.length())
        if (j > 1) p[j].addScaledVector(delta, 0.5 * error)
        p[j + 1].addScaledVector(delta, j > 1 ? -0.5 * error : -error)
        constrain(g, j + 1)
      }
    }
    // Final forward projection keeps the 70 mm cut length even after a pose change.
    for (let j = 1; j < SECTIONS; j++) {
      delta.subVectors(p[j + 1], p[j]).normalize()
      p[j + 1].copy(p[j]).addScaledVector(delta, h)
      constrain(g, j + 1, true)
    }
  }
  function dress(g: Tassel, i: number, flat: boolean) {
    const { p, anchor, tangent, frame } = g
    const up = frame.across
    const rootDir = axis.subVectors(p[1], anchor).normalize()
    for (let z = 0; z < 2; z++) {
      let shift = 0
      for (let k = 0; k < 13; k++) {
        const theta = (Math.PI * 2 * k) / 12
        loops[k]
          .copy(anchor)
          .addScaledVector(rootDir, 0.0042 + 0.0019 * z + 0.00092 * Math.cos(theta + g.sway + 0.45 * z))
          .addScaledVector(up, 0.00349 * Math.cos(theta))
          .addScaledVector(frame.normal, 0.00348 * Math.sin(theta))
        if (!flat) {
          const body = bodies[g.v],
            knot = loops[k]
          const [rx, rz] = torsoRadii(knot.y - body.y + DEFAULT_NECK_Y, radiiAt)
          const x = (knot.x - body.x) / (rx + 0.0019)
          shift = Math.max(shift, body.z + (rz + 0.0019) * Math.sqrt(Math.max(0, 1 - x * x)) - knot.z)
        }
      }
      for (const p0 of loops) p0.z += shift
      knots.strand(i * 2 + z, loops, rootDir, radii, init ? g.knot : null)
    }
    for (let j = 0; j < plies; j++) {
      const th = g.threads[j]
      for (let k = 0; k <= steps; k++) {
        const t = k / steps
        const u = t * th.length * SECTIONS
        const a = Math.min(SECTIONS - 1, Math.floor(u))
        const phi = th.angle + th.twist * t + 0.28 * Math.sin(7 * t + th.shift)
        const w = k === 0 ? 0.0033 : 0.00224 + 0.0029 * t + 0.00035 * Math.sin(13 * t + th.shift)
        axis.subVectors(p[a + 1], p[a]).normalize()
        forward.crossVectors(axis, up).normalize()
        right.crossVectors(forward, axis).normalize()
        pts[k]
          .lerpVectors(p[a], p[a + 1], u - a)
          .addScaledVector(right, w * Math.cos(phi) + 0.00087 * t * Math.sin(t * 15 + th.shift))
          .addScaledVector(forward, w * (k === 0 ? 0.24 : 0.91) * Math.sin(phi))
        if (k === 0) pts[k].addScaledVector(tangent, -0.0025)
      }
      batch.strand(i * plies + j, pts, up, th.radii, init ? th.tint : null)
    }
  }
  function update(dt: number, flow: VectorInput, flat: boolean, reset = false, pose: DrapePose = {}) {
    for (const key of ['left', 'right'] as const)
      if (pose[key]) {
        const destination = bodies[key === 'right' ? 1 : 0],
          source = pose[key]
        if ('x' in source) destination.copy(source)
        else destination.fromArray(source)
      }
    if (flow && 'x' in flow) wind.copy(flow)
    else wind.fromArray(flow ?? [0, 0, 0])
    wind.clampLength(0, 4)
    const frames = Math.max(1, Math.ceil(dt * 120))
    elapsed += dt
    for (let j = 0; j < groups.length; j++) {
      const g = groups[j]
      const frame = drape.sample(g.u, g.v, g.frame)
      g.tangent.copy(frame.along).multiplyScalar(g.v ? 1 : -1)
      if (!flat) g.tangent.lerp(DOWN, 0.38).normalize()
      temp.copy(frame.position).addScaledVector(frame.normal, -0.5 * drape.thickness)
      const jump = temp.distanceToSquared(g.anchor) > 0.025 ** 2
      g.anchor.copy(temp)
      if (init || flat || reset || jump || dt === 0) {
        for (let k = 0; k <= SECTIONS; k++) {
          if (k === 0) g.p[k].copy(g.anchor)
          else {
            g.p[k].copy(g.p[k - 1]).addScaledVector(flat || k === 1 ? g.tangent : DOWN, g.h)
            if (!flat) constrain(g, k, true)
          }
          g.old[k].copy(g.p[k])
        }
      } else {
        for (let n = 0; n < frames; n++) advance(g, dt / frames)
      }
      dress(g, j, flat)
    }
    init = false
    batch.flush()
    knots.flush()
  }
  return { ply: batch.geometry, knot: knots.geometry, update, groups }
}
