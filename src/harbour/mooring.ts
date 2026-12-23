import type { FloatingBody } from './boats.ts'
import { type Material, type Vector3, DynamicDrawUsage } from 'three'
import { Batch, V, TAU } from './geometry.ts'

// Solve sinh(v) / v = sqrt(L² - Δy²) / horizontalSpan, where v = span / 2a.
// A nearly taut line uses the small-angle limit of the same equation.
function catenary(span: number, rise: number, length: number) {
  const ratio = Math.sqrt(length * length - rise * rise) / span
  let v = Math.sqrt(Math.max(0.00001, 6 * (ratio - 1)))
  for (let i = 0; i < 3; i++) {
    const sh = Math.sinh(v)
    v -= (v * (sh - v * ratio)) / (v * Math.cosh(v) - sh)
  }
  const a = span / (2 * v),
    m = Math.atanh(rise / length)
  const origin = Math.cosh(m - v)
  return (t: number) => a * (Math.cosh(m + v * (2 * t - 1)) - origin)
}

interface Anchor {
  p: Vector3
  body?: FloatingBody
}

export function makeMoorings([port, starboard, pontoon]: FloatingBody[], material: Material) {
  const cleat = (body: FloatingBody, i: number) => ({ body, p: body.eyes[i] })
  const lines: [from: Anchor, to: Anchor, slack: number][] = [
    [{ p: V(-0.12, 1.91, -34.48) }, { body: port, p: V(0, 1.129, port.length / 2 + 0.014) }, 0.123],
    [cleat(port, 1), cleat(pontoon, 1), 0.135],
    [cleat(port, 0), cleat(pontoon, 0), 0.113],
    [cleat(starboard, 1), cleat(pontoon, 2), 0.143],
    [cleat(starboard, 0), cleat(pontoon, 3), 0.127],
  ]
  const segments = 18,
    sides = 5,
    radius = 0.018
  const b = new Batch(),
    zero = V(0, 0, 0)
  for (let k = 0; k < lines.length; k++) {
    b.grid(sides, segments, (u, t) => b.vertex(zero, 0x987656, 0, u * radius * TAU, t * 3))
  }
  const ropes = b.mesh('Hemp mooring lines', material, false)
  ropes.geometry.userData = { segments, sides, count: lines.length }
  const { position, normal } = ropes.geometry.attributes
  position.setUsage(DynamicDrawUsage)
  normal.setUsage(DynamicDrawUsage)
  const start = V(),
    end = V(),
    length: number[] = []
  const anchor = (vec: Vector3, { body, p }: Anchor) =>
    body ? vec.copy(p).applyMatrix4(body.mesh.matrix) : vec.copy(p)

  function update() {
    let vertex = 0
    for (let i = 0; i < lines.length; i++) {
      const [from, to, slack] = lines[i]
      anchor(start, from)
      anchor(end, to)
      const rise = end.y - start.y,
        dx = end.x - start.x,
        dz = end.z - start.z
      const span = Math.hypot(dx, dz),
        distance = Math.hypot(span, rise)
      length[i] ??= distance + slack
      const height = catenary(span, rise, Math.max(distance + 0.001, length[i]))
      for (let s = 0; s <= segments; s++) {
        const t = s / segments,
          h = height(t)
        const dh = (height(t + 0.002) - height(t - 0.002)) * 250
        const ds = Math.hypot(span, dh)
        for (let k = 0; k <= sides; k++) {
          const a = (TAU * k) / sides,
            c = Math.cos(a),
            q = Math.sin(a)
          const nx = (dz * c - (dx * q * dh) / ds) / span
          const nz = (-dx * c - (dz * q * dh) / ds) / span
          const ny = (q * span) / ds
          normal.setXYZ(vertex, nx, ny, nz)
          position.setXYZ(
            vertex,
            start.x + dx * t + nx * radius,
            start.y + h + ny * radius,
            start.z + dz * t + nz * radius,
          )
          vertex++
        }
      }
    }
    position.needsUpdate = normal.needsUpdate = true
    if (!ropes.geometry.boundingSphere!.radius) {
      ropes.geometry.computeBoundingSphere()
      ropes.geometry.boundingSphere!.radius += 0.65
    }
  }
  return { ropes, update }
}
