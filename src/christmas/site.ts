import type { Vector3 } from 'three'
import { clamp, mix, smooth } from '../field.ts'
import { windAt } from '../weather/wind.ts'

// World coordinates in metres. Keep the clearing, resonators and light
// sources in the same frame as the surrounding snow, even at lower LODs.
export const firSite = { x: -7.215, y: 3.024, z: -14.54, yaw: 0.46, scale: 1.613 }
export const hearthSite = { x: 1.087, y: 2.971, z: -13.87, scale: 1.76 }
export const snowmanSite = { x: 3.91, y: 2.921, z: -14.19, yaw: -0.48 }
export const woodSite = {
  x: 5.46,
  y: 2.746,
  z: -15.38,
  yaw: -0.31,
  w: 0.95,
  d: 0.7,
  c: Math.cos(-0.31),
  s: Math.sin(-0.31),
}
// Outside the outermost rough edge of the stone ring. A small margin
// leaves the stones solidly seated even on interpolated terrain triangles.
export const hearthRadius = 0.514 * hearthSite.scale
export const stacks = [
  // Old fish crates at the landward gable, placed along its 17 degree turn.
  [-12.87, 1.898, -20.92, 1.02, 0.54, 0.73, -0.25, 1, 0],
  [-11.61, 1.871, -20.54, 1.06, 0.54, 0.77, -0.34, 2, 1],
  [-12.39, 1.845, -19.68, 0.77, 0.455, 0.59, 0.042, 0, 2],
  // A pair beside the window, leaving the path to the door clear.
  [-6.41, 2.018, -21.37, 0.93, 0.52, 0.62, -0.21, 1, 5],
  [-5.56, 2.014, -22.11, 0.72, 0.43, 0.51, -0.91, 0, 6],
  // The tree's woven collar stays visible between the two small groups.
  [-8.79, 3.032, -14.61, 0.82, 0.45, 0.65, 0.38, 0, 3],
  [-8.14, 3.087, -13.55, 0.66, 0.32, 0.49, 0.75, 0, 4],
  [-5.28, 2.974, -14.94, 0.98, 0.52, 0.65, 0.15, 1, 7],
  [-4.11, 3.083, -14.67, 0.83, 0.42, 0.58, 0.57, 1, 8],
  [-5.73, 3.037, -13.94, 0.77, 0.42, 0.55, -0.32, 0, 9],
  [-4.69, 3.064, -13.65, 0.61, 0.33, 0.47, 0.16, 0, 10],
].map(([x, y, z, w, h, d, yaw, levels, style]) => ({
  x,
  y,
  z,
  w,
  h,
  d,
  yaw,
  levels,
  style,
  c: Math.cos(yaw),
  s: Math.sin(yaw),
}))

export type Footprint = Pick<typeof woodSite, 'x' | 'z' | 'w' | 'd' | 'c' | 's'>

export function signedFootprint(x: number, z: number, q: Footprint) {
  const u = x - q.x,
    v = z - q.z
  const dx = Math.abs(q.c * u - q.s * v) - q.w * 0.5,
    dz = Math.abs(q.s * u + q.c * v) - q.d * 0.5
  return Math.max(dx, dz) <= 0 ? Math.max(dx, dz) : Math.hypot(Math.max(0, dx), Math.max(0, dz))
}

// Offset lobes mark the uneven edge left by several shovel strokes.
// Negative distances describe the exposed ground on the fire side.
export function clearingEdge(x: number, z: number) {
  const u = x - hearthSite.x,
    v = z - hearthSite.z
  if (Math.abs(u) > 3.3 || Math.abs(v) > 2.9) return 2
  const r = Math.hypot(0.87 * u, v)
  return (
    Math.min(
      r - 1.31,
      Math.hypot(u + 1.09, 1.19 * (v - 0.31)) - 0.69,
      Math.hypot((u - 1.18) * 0.81, v + 0.33) - 0.672,
      Math.hypot((u + 0.31) * 0.79, v + 0.64) - 0.82,
      Math.hypot(u - 0.617, (v - 0.86) * 1.06) - 0.62,
    ) +
    0.073 * Math.sin(4.3 * u + 2.91 * v) +
    0.043 * Math.sin(6.33 * v - 1.17 * u) +
    0.027 * Math.sin(12 * u + 10 * v)
  )
}

export function prepareSnow(x: number, z: number, y: number, grain: number) {
  if (z < -23.5 || z > -10.6 || x < -14.5 || x > 10) return y
  const r = Math.hypot(x - hearthSite.x, z - hearthSite.z)
  if (r < 3.1) {
    const edge = clearingEdge(x, z) + 0.083 * grain
    const grit = smooth(hearthRadius + 0.048, hearthRadius + 0.218, r)
    const floor = hearthSite.y + 0.005 + grit * (0.002 + 0.024 * grain + 0.029 * smooth(-0.73, -0.103, edge))
    const bank =
      (0.047 + 0.041 * grain + 0.019 * Math.sin(x * 9.32)) * Math.exp(-((edge - 0.206) ** 2) / 0.057)
    y = mix(floor, y + bank, smooth(-0.135, 0.344, edge))
  }
  const foot = Math.hypot(x - snowmanSite.x, z - snowmanSite.z)
  if (foot < 0.85) {
    const lip = 0.021 * Math.exp(-((foot - 0.306) ** 2) / 0.0064)
    y = mix(snowmanSite.y + 0.005 * grain + lip, y, smooth(0.344, 0.85, foot))
  }
  if (Math.abs(x - woodSite.x) < 1.05 && Math.abs(z - woodSite.z) < 1.05)
    y = mix(woodSite.y + 0.019 + 0.006 * grain, y, smooth(0.057, 0.334, signedFootprint(x, z, woodSite)))
  const basket = Math.hypot(x - firSite.x, z - firSite.z)
  if (basket < 1.2) y = mix(firSite.y + 0.01, y, smooth(0.696, 1.17, basket))
  // Neighbouring footprints share a transition zone. Both supports must
  // stay level even where the other one's feathered edge runs under them.
  let weight = 1
  for (const q of stacks) {
    if (Math.abs(q.x - x) > 1.14 || Math.abs(q.z - z) > 1.14) continue
    const b = signedFootprint(x, z, q)
    if (b >= 0.42) continue
    const level = q.y + 0.014 + 0.007 * grain
    if (b <= 0.045) return level
    const w = 1 / smooth(0.045, 0.42, b) - 1
    y += w * level
    weight += w
  }
  return y / weight
}

// A short-range diffuse contact term, baked once at vertex density.
// Objects themselves still cast directional shadows in the live scene.
export function contactOcclusion(x: number, z: number) {
  if (z < -24 || z > -11 || x < -14 || x > 11) return 1
  const distance = Math.hypot(x - firSite.x, z - firSite.z)
  let visible = 0.28 + 0.72 * smooth(0.5, 1.61, distance)
  visible *= 0.2 + 0.8 * smooth(0.206, 0.72, Math.hypot(x - snowmanSite.x, z - snowmanSite.z))
  if (Math.abs(x - woodSite.x) < 1.2 && Math.abs(z - woodSite.z) < 1.2)
    visible *= 1 - 0.77 * Math.exp(-Math.max(0, signedFootprint(x, z, woodSite)) * 9.4)
  for (const q of stacks) {
    if (!q.levels || Math.abs(x - q.x) > 1.21 || Math.abs(z - q.z) > 1.21) continue
    const s = Math.max(0, signedFootprint(x, z, q))
    visible *= 1 - 0.84 * Math.exp(-s * (q.levels ? 7.9 : 13.7))
  }
  return clamp(visible, 0.075, 1)
}

// Convert from world metres per second to the fire asset's coordinates.
// Shelter near the ground affects the speed, never the wind direction.
export function hearthWind(t: number, out: Vector3) {
  return windAt(t, out).multiplyScalar(0.74 / hearthSite.scale)
}

export function heatAt(t: number) {
  return 1.32 + 0.096 * Math.sin(0.81 * t + 0.71) + 0.064 * Math.sin(0.21 * t + 1.78)
}
