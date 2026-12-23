// A single continuous take. Angles are in radians, focus is expressed as
// optical magnification, and the eye follows the same short arc as a drag.
export const tourDuration = 60
// The 2500 × 1301 reference has a 58.46° vertical field. Pitch down
// another 1.67° to leave snow below the front row of presents.
export interface Pose {
  yaw: number
  pitch: number
  zoom: number
}
export const home: Readonly<Pose> = Object.freeze({ yaw: -0.1335, pitch: 0.0209, zoom: 0.9 })
const frames = [
  [0, home.yaw, home.pitch, home.zoom],
  [3, 0.018, -0.006, 1.13],
  [11, 0.669, -0.067, 4.18],
  [13, 0.682, -0.086, 4.53],
  [19, 0.586, -0.209, 4.42],
  [21, 0.572, -0.231, 4.62],
  [25, 0.49, -0.348, 3.92],
  [27, 0.457, -0.351, 3.59],
  [31, 0.198, -0.258, 2.04],
  [36, -0.139, -0.397, 3.18],
  [38, -0.195, -0.406, 3.63],
  [42, -0.348, -0.383, 5.26],
  [45, -0.362, -0.373, 6.03],
  [51, 0.016, -0.251, 4.1],
  [53, 0.027, -0.224, 3.68],
  [57, 0.071, -0.076, 1.55],
  [tourDuration, home.yaw, home.pitch, home.zoom],
]

// Hermite tangents are limited by both neighbouring slopes. Changes of
// direction come to rest and the rate of zoom is linear in log focal length.
export function cameraPath(initial?: Pose) {
  const keys = frames.map(([t, x, y, z]) => [t, x, y, Math.log(z)])
  if (initial) keys[0] = [0, initial.yaw, initial.pitch, Math.log(initial.zoom)]
  const slopes = keys.map((p, i) => {
    if (i === 0 || i === keys.length - 1) return [0, 0, 0, 0]
    const prev = keys[i - 1],
      next = keys[i + 1]
    return p.map((v, k) => {
      const a = (v - prev[k]) / (p[0] - prev[0]),
        b = (next[k] - v) / (next[0] - p[0])
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
    })
  })
  return (time: number) => {
    const t = Math.min(tourDuration, Math.max(0, time))
    let i = 0
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++
    const a = keys[i],
      b = keys[i + 1],
      dt = b[0] - a[0]
    const u = (t - a[0]) / dt,
      v = 1 - u
    const channel = (k: number) =>
      (1 + 2 * u) * v * v * a[k] +
      (1 + 2 * v) * u * u * b[k] +
      dt * u * v * (v * slopes[i][k] - u * slopes[i + 1][k])
    return { yaw: channel(1), pitch: channel(2), zoom: Math.exp(channel(3)) }
  }
}
export const tourPose = cameraPath()
