import { Vector3 } from 'three'
import type { Fork } from './fir-growth.ts'
import { random, clamp, TAU } from './craft.ts'

// Approximate dimensions for clearance in the outer shell of the crown.
// [number, minimum Y, maximum Y, front projection, vertical drop, radius]
const recipe = {
  bow: [9, 0.72, 1.98, 0.07, -0.077, 0.091],
  straw: [8, 0.8, 2.05, 0.069, -0.094, 0.08],
  cone: [14, 0.55, 1.29, 0.071, -0.079, 0.054],
  bell: [9, 0.68, 1.96, 0.071, -0.081, 0.055],
  berry: [16, 0.58, 2.1, 0.064, 0.036, 0.054],
}
export type OrnamentKind = keyof typeof recipe | 'grass'

interface Placement extends Fork {
  p: Vector3
  angle: number
  layer: string
  scale: number
  clearance: number
}
export interface OrnamentSite extends Placement {
  kind: OrnamentKind
  lean?: number
  band?: number
  u?: number
}
export interface GinkgoSite extends Placement {
  count: number
  tilt: number
  pull: Vector3
  band: number
  u: number
}

const front = {
  bow: [-0.33, 1.27],
  straw: [0.56, 1.67],
  cone: [0.39, 0.68],
  bell: [-0.86, 0.89],
  berry: [0.87, 1.16],
}
const patches = [
  [0.08, 1.48, 0.5, 0.17],
  [-0.72, 1.07, 0.53, 0.19],
  [1.04, 1.29, 0.42, 0.22],
  [0.6, 0.82, 0.49, 0.15],
  [-1.57, 1.48, 0.62, 0.26],
  [2.14, 1.56, 0.53, 0.22],
  [2.62, 0.91, 0.56, 0.19],
  [-2.7, 1.28, 0.55, 0.26],
  [-2.14, 0.71, 0.56, 0.16],
]
function angleGap(a: number, b: number) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
}
const layer = (y: number) => (y < 0.98 ? 'lower' : y < 1.77 ? 'middle' : 'upper')

// The same flower rope makes four loose passes across the front. Knots
// correspond to heights in metres around the crown at unwrapped azimuths.
// The lower and upper swags tip in opposite directions with dips between
// their support points. The path guides the florist; it has no visible mesh.
const line = [
  [-1.08, 1.82],
  [-0.47, 1.86],
  [0.38, 1.947],
  [1.1, 2.069],
  [2.14, 1.91],
  [3.47, 1.85],
  [4.57, 1.72],
  [5.23, 1.765],
  [5.92, 1.688],
  [6.53, 1.53],
  [7.41, 1.485],
  [8.19, 1.59],
  [9.25, 1.51],
  [10.21, 1.37],
  [11.03, 1.3],
  [11.69, 1.19],
  [12.18, 1.145],
  [12.78, 1.225],
  [13.56, 1.307],
  [14.68, 1.19],
  [15.86, 1.065],
  [16.95, 1.093],
  [17.63, 0.957],
  [18.4, 0.916],
  [19.15, 0.719],
  [19.94, 0.644],
  [20.63, 0.711],
  [21.48, 0.77],
  [22.24, 0.661],
  [22.96, 0.62],
]
function height(t: number) {
  const i = Math.max(
    1,
    line.findIndex(([a]) => a >= t),
  )
  if (t <= line[0][0]) return line[0][1]
  if (t >= line.at(-1)![0]) return line.at(-1)![1]
  const [x, a] = line[i - 1],
    [u, b] = line[i],
    s = (t - x) / (u - x),
    r = 1 - s
  const prev = line[Math.max(0, i - 2)],
    next = line[Math.min(line.length - 1, i + 1)]
  const left = (b - prev[1]) / (u - prev[0]),
    right = (next[1] - a) / (next[0] - x)
  return a * r * r * (1 + 2 * s) + b * s * s * (1 + 2 * r) + (u - x) * r * s * (r * left - s * right)
}
function drapeAt(t: number) {
  const angle = t + 0.21,
    y = height(t)
  const track = 1.005 - 0.398 * y + 0.011 * Math.cos(t * 3 + 0.78)
  const radius = track - 0.048 * Math.sin(t) ** 4
  const p = new Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius)
  const slope = (height(t + 0.01) - height(t - 0.01)) / 0.02
  const band = Math.max(0, 3 - Math.floor((t + Math.PI) / TAU))
  return {
    angle,
    band,
    p,
    slope: Math.atan2(slope, radius),
    speed: Math.hypot(slope * 1.075, track),
    u: (t - line[0][0]) / (line.at(-1)![0] - line[0][0]),
  }
}

export function arrangement(forks: Fork[], seed = 20261225, secondaryForks: Fork[] = []) {
  const rng = random(seed ^ 0x14dff),
    used = new Set<number>(),
    reserved = new Set<number>()
  const all = forks.map((f) => {
    const angle = Math.atan2(f.radial.x, f.radial.z),
      y = f.position.y
    const gold = patches.reduce(
      (best, [theta, h, dx, dy]) =>
        Math.max(best, Math.exp(-0.5 * ((angleGap(angle, theta) / dx) ** 2 + ((h - y) / dy) ** 2))),
      0,
    )
    return { ...f, angle, gold, layer: layer(y) }
  })
  const ornaments: OrnamentSite[] = [],
    ginkgo: GinkgoSite[] = []
  const locked: { point: Vector3; radius: number; kind: string; id: number; branch: number }[] = []
  const chosen = (f: Fork, point: Vector3, radius: number, kind: string) => {
    used.add(f.id)
    locked.push({ point, radius, kind, id: f.id, branch: f.branch })
  }
  // Keep the entire leader and a small number of branches bare.
  for (const f of forks)
    if (f.whorl === 11 || ((f.branch * 23 + (seed >>> 0)) % 17 === 15 && f.whorl !== 4))
      reserved.add(f.branch)
  const free = (f: Fork) => !used.has(f.id) && !reserved.has(f.branch)
  for (const kind of Object.keys(recipe) as (keyof typeof recipe)[]) {
    const [count, yLo, yHi, dr, dy, rad] = recipe[kind]
    const [start, height] = front[kind]
    for (let i = 0; i < count; i++) {
      const accent = i === 2 && kind === 'bow'
      const t = accent ? 0.42 : i === 0 ? start : start + (TAU * i) / count + (rng() - 0.5) * 1.5
      const y = accent ? 1.25 : i === 0 ? height : yLo + (yHi - yLo) * rng()
      let best = -Infinity,
        winner: OrnamentSite | undefined
      const size = 0.88 + 0.28 * rng()
      for (const f of all) {
        const fy = f.position.y
        if (!free(f) || f.reach < 0.71 || fy < yLo || fy > yHi) continue
        const scale = size * clamp(1.11 - (fy - 0.65) * 0.22, 0.74, 1.1)
        const p = f.position.clone().addScaledVector(f.radial, dr * scale)
        p.y += dy * scale
        const radius = rad * scale
        let close = 0,
          collision = false
        for (const a of locked) {
          const d = a.point.distanceTo(p) / (radius + a.radius)
          if (d < 1.1 || a.branch === f.branch) {
            collision = true
            break
          }
          close += Math.max(0, 1.9 - d)
        }
        if (collision) continue
        const metric = angleGap(f.angle, t) + Math.abs(fy - y) * 1.86
        const offset =
          kind === 'bow' || kind === 'berry'
            ? Math.cos(f.angle * 1.3) * Math.exp(-((fy - 1.35) ** 2) / 0.06)
            : 0
        const score =
          rng() * 0.39 -
          metric * (i === 0 || accent ? 2.6 : 0.78) +
          1.96 * f.reach -
          close * 0.22 -
          0.32 * f.gold -
          0.38 * offset
        if (score > best) {
          best = score
          winner = { ...f, kind, scale, p, clearance: radius }
        }
      }
      if (winner) {
        chosen(winner, winner.p, winner.clearance, kind)
        ornaments.push(winner)
      }
    }
  }
  // Keep the other ornaments' original seeded run intact. One cut fan
  // per fork, seated on the nearest suitable limb along the curved route.
  const lateral = secondaryForks.map((f) => ({
    ...f,
    angle: Math.atan2(f.radial.x, f.radial.z),
    layer: layer(f.position.y),
  }))
  const branchPoints = [...all, ...lateral].filter((f) => free(f) && f.reach > 0.6 && f.radius > 0.00113)
  const side = new Vector3(),
    point = new Vector3()
  const vine = random(seed ^ 0x7c31c9)
  let previous: GinkgoSite | undefined
  for (let t = line[0][0]; t < line.at(-1)![0];) {
    const slot = drapeAt(t)
    const sizeFactor = clamp(1.525 - 0.355 * slot.p.y, 0.735, 1.285) * (0.91 + 0.16 * vine())
    const scale = sizeFactor * (0.972 + 0.031 * Math.cos(4.12 * t) - 0.065 * Math.sin(t) ** 4)
    const fullness = vine()
    const spacing = (0.076 + 0.023 * vine()) * sizeFactor
    const flip = Math.sin(t * 1.26) + 0.86 * (vine() - 0.5) < -0.29 ? -1 : 1
    const aim = clamp(slot.slope * 0.63 - flip * (0.855 + 0.68 * vine()), -1.8, 1.8)
    const angles = [aim, aim * 0.51, -aim * 0.9, -aim * 0.41]
    let best = Infinity,
      winner: GinkgoSite | undefined
    for (const f of branchPoints) {
      if (!free(f) || f.position.distanceToSquared(slot.p) > 0.07 || angleGap(f.angle, slot.angle) > 0.73)
        continue
      const count =
        f.layer === 'upper'
          ? 3 + Math.floor(fullness * 2)
          : f.layer === 'lower'
            ? 5 + Math.floor(fullness * 3)
            : 4 + Math.floor(fullness * 3)
      side.set(f.radial.z, 0, -f.radial.x)
      for (const tilt of angles) {
        point
          .copy(f.position)
          .addScaledVector(f.radial, 0.059 * scale)
          .addScaledVector(side, -0.056 * scale * Math.sin(tilt))
        point.y += scale * (0.06 * Math.cos(tilt) - 0.004)
        // Curve the bundled petioles towards the drape while the ties stay
        // seated at their forks. Limit the reach of each cut stem.
        const pull = slot.p.clone().sub(point).multiplyScalar(0.7)
        pull.addScaledVector(f.radial, 0.014).clampLength(0, 0.045 * scale)
        point.add(pull)
        const dx = point.x - slot.p.x,
          dy = point.y - slot.p.y,
          dz = point.z - slot.p.z
        const ax = dx * Math.cos(slot.angle) - dz * Math.sin(slot.angle)
        const depth = dx * Math.sin(slot.angle) + dz * Math.cos(slot.angle)
        const dist = Math.hypot(ax, dy)
        if (dist > 0.125 * scale || depth < -0.193 || depth > 0.126) continue
        const size = (0.049 + 0.002 * (count - 3)) * sizeFactor
        let cost =
          dist * dist * 265 +
          dy * dy * 150 +
          depth * depth * 88 +
          (depth < 0 ? -depth * 3.46 : 0) +
          pull.lengthSq() * 33 +
          0.32 * (1 - f.reach) +
          (tilt === aim ? 0 : 0.061)
        if (cost >= best) continue
        if (previous && previous.u > slot.u - 0.04) {
          const gap = previous.p.distanceTo(point)
          cost += Math.min(1.9, (gap - spacing) ** 2 * 64)
        }
        for (const near of locked) {
          const d = near.point.distanceToSquared(point)
          if (d > 0.042) continue
          const margin = Math.sqrt(d) / (size + near.radius)
          if (margin < (near.kind === 'ginkgo' ? 0.723 : 0.82)) {
            cost = Infinity
            break
          }
          cost += Math.max(0, 1.06 - margin) * 0.95
        }
        if (cost < best) {
          best = cost
          winner = {
            ...f,
            p: point.clone(),
            scale,
            count,
            tilt,
            pull,
            band: slot.band,
            u: slot.u,
            clearance: size,
          }
        }
      }
    }
    if (winner) {
      chosen(winner, winner.p, winner.clearance, 'ginkgo')
      ginkgo.push(winner)
      previous = winner
    }
    t += spacing / slot.speed
  }
  // Thread the plumes between adjacent fans. Each stalk has a separate
  // cotton binding, within the same run of leaves, and leans with the swag.
  const plumes = [-0.64, 3.45, 5.92, 7.08, 10.48, 12.42, 15.67, 18.42, 19.43]
  for (const t of plumes) {
    const slot = drapeAt(t)
    const scale = clamp(1.23 - 0.166 * slot.p.y, 0.83, 1.07) * (0.93 + 0.13 * vine())
    const goal = slot.p.clone().multiplyScalar(1 + 0.026 / Math.hypot(slot.p.x, slot.p.z))
    goal.y = slot.p.y + 0.037
    const lean = 64 * Math.sign(slot.slope || 1) + 29 * (vine() - 0.5)
    let winner: OrnamentSite | undefined,
      best = Infinity
    for (const f of branchPoints) {
      if (!free(f)) continue
      side.set(f.radial.z, 0, -f.radial.x)
      const p = point
        .copy(f.position)
        .addScaledVector(f.radial, 0.093 * scale)
        .addScaledVector(side, lean * 0.00066 * scale)
      p.y += 0.133 * scale
      const distance = p.distanceTo(goal)
      let cost = distance * distance * 4.3 + 0.022 * (1 - f.reach),
        near = Infinity
      if (cost > best) continue
      for (const a of locked) {
        const d = a.point.distanceToSquared(p)
        if (a.kind === 'ginkgo') {
          near = Math.min(near, Math.sqrt(d))
          if (d < 0.023 && p.y < a.point.y + 0.038 && a.point.dot(f.radial) > p.dot(f.radial) - 0.01)
            cost += 0.072
        } else if (d < (a.radius + 0.028) ** 2) {
          cost = Infinity
          break
        }
      }
      cost += 5 * (near - 0.073) ** 2
      if (cost < best) {
        best = cost
        winner = {
          ...f,
          kind: 'grass',
          scale,
          p: p.clone(),
          band: slot.band,
          u: slot.u,
          lean,
          clearance: 0.053 * scale,
        }
      }
    }
    if (winner) {
      chosen(winner, winner.p, winner.clearance, 'grass')
      ornaments.push(winner)
    }
  }
  return { ginkgo, ornaments, reserved: [...reserved] }
}
