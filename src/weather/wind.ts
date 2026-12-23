import type { Vector3 } from 'three'

// Metres, seconds, +Z from the fjord towards the bank. Angles in the wave
// spectrum describe propagation (downwind), clockwise from +Z towards +X.
export const bearing = -33.5
const a = (bearing * Math.PI) / 180
export const downwind = Object.freeze({ x: Math.sin(a), z: Math.cos(a) })
export const meanSpeed = 1.55

// Alongshore and transverse gusts have different correlation times. Keep
// an explicit primitive for snowfall and water: no frame-rate-dependent
// integration and no multiplying the current wind by the elapsed time.
const modes = [
  [0.39, 0.92, 0.72, 0],
  [0.205, 2.08, 0.36, 0],
  [0.093, 3.78, 0.14, 0],
  [0.076, 0.264, 1.35, 0],
  [0.149, 0.63, 1.7, 1],
  [0.067, 1.88, 0.28, 1],
  [0.04, 0.171, 0.8, 1],
].map(([amp, omega, phase, axis]) => ({ amp, omega, phase, axis, cos0: Math.cos(phase) }))

function flow(t: number, out: Vector3, integral: boolean) {
  let u = integral ? meanSpeed * t : meanSpeed,
    v = 0
  for (const m of modes) {
    const p = m.omega * t + m.phase
    const d = integral ? (m.amp * (m.cos0 - Math.cos(p))) / m.omega : m.amp * Math.sin(p)
    if (m.axis) v += d
    else u += d
  }
  return out.set(downwind.x * u + downwind.z * v, 0, downwind.z * u - downwind.x * v)
}

export function windAt(t: number, out: Vector3) {
  return flow(t, out, false)
}
export function driftAt(t: number, out: Vector3) {
  return flow(t, out, true)
}
