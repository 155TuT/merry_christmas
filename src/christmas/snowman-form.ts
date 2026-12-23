import { field, smooth } from '../field.ts'

// Local metres. The three rolls settle into one another under their own
// weight. The outer snow surface, the knitted collar and the fringe tests
// all use this profile. Azimuth increases from +Z towards +X.
export const rolls = [
  { y: 0.4, rx: 0.516, ry: 0.447, rz: 0.493, dx: -0.009, dz: -0.006, grain: 0.995 },
  { y: 0.985, rx: 0.378, ry: 0.351, rz: 0.362, dx: 0.012, dz: 0.004, grain: 0.88 },
  { y: 1.473, rx: 0.285, ry: 0.274, rz: 0.279, dx: -0.003, dz: 0.009, grain: 0.61 },
]

const drift = field(7821),
  crust = field(55661)
export const neckY = 1.283

export function snowRadius(y: number, theta = 0) {
  const s = Math.sin(theta),
    c = Math.cos(theta)
  let r = 0
  for (const q of rolls) {
    const t = (y - q.y) / q.ry
    if (Math.abs(t) >= 1) continue
    const k = Math.sqrt(1 - t * t)
    const rad = k * (1 / Math.hypot(s / q.rx, c / q.rz) + q.dx * s + q.dz * c)
    const x = s * rad,
      z = c * rad
    const compression =
      0.013 * drift(4.7 * x + 2.2 * z, 6.7 * y - 3.7 * z) +
      0.007 * drift(13.2 * z - 5.1 * x, 11.3 * y + 4.7 * x) +
      0.0035 * crust(36 * x + 26 * z, 33 * y - 18 * z) +
      0.0017 * crust(61 * z + 27 * y, 72 * x - 37 * y)
    const layer = rad + k * q.grain * compression
    // A little packed snow closes the line between the rolls.
    const blend = Math.max(0, 0.034 - Math.abs(r - layer))
    r = Math.max(r, layer) + (r > 0 ? (blend * blend) / 0.136 : 0)
  }
  return r
}

// Approximate a charcoal line traced with a mitten on the lower cheek.
export function smile(theta: number) {
  const t = theta / 0.483
  return 1.387 + 0.038 * t * t + 0.0024 * Math.sin(10.8 * theta - 0.13) + 0.0011 * Math.sin(28.6 * theta)
}
export function smileDepth(y: number, theta: number) {
  if (y < 1.35 || y > 1.46 || Math.abs(theta) > 0.56) return 0
  const a = Math.min(0.477, Math.max(-0.497, theta))
  const d = Math.hypot(y - smile(a), (theta - a) * 0.273)
  return (1 - smooth(0.002, 0.018, d)) * 0.008
}
