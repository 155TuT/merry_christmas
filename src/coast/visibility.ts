import { BufferAttribute, type BufferGeometry, type Vector3 } from 'three'
import { clamp } from '../field.ts'

interface Grid {
  nx: number
  nz: number
  x0: number
  z0: number
}

// Static visibility only. Irradiance, the bulb and the view-dependent ice
// response remain dynamic. An angular horizon along each column of the sash
// captures self-shadowing from the actual snow mesh, even on lower LODs.
export function bakeExposure(geometry: BufferGeometry, { nx, nz, x0, z0 }: Grid, windowPosition?: Vector3) {
  const pos = geometry.attributes.position.array,
    stride = nx + 1
  const horizon = new Float32Array((nx + 1) * (nz + 1) * 3)
  // Uniform part of the high-resolution grid surrounding the house.
  const cols = nx - 2 * x0,
    rows = nz - 2 * z0
  const ox = pos[x0 * 3],
    oz = pos[z0 * stride * 3 + 2]
  const dx = (pos[3 * (x0 + cols)] - ox) / cols,
    dz = (pos[3 * (z0 + rows) * stride + 2] - oz) / rows
  const sector = [1, stride + 1, stride, stride - 1, -1, -stride - 1, -stride, 1 - stride]
  const inverse = sector.map((_, i) => 1 / (i % 2 ? Math.hypot(dx, dz) : i % 4 ? dz : dx))
  // Use the actual, alternating triangular faces for a height query.
  function sample(x: number, z: number) {
    const i = Math.floor(x),
      j = Math.floor(z),
      u = x - i,
      v = z - j
    const a = 3 * (i + j * stride) + 1
    const h = pos[a],
      right = pos[a + 3],
      low = pos[a + 3 * stride],
      end = pos[a + 3 * stride + 3]
    if ((i + j) % 2 === 0)
      return u + v < 1
        ? h + u * (right - h) + v * (low - h)
        : end + (1 - u) * (low - end) + (1 - v) * (right - end)
    return u < v ? h + v * (low - h) + u * (end - low) : h + u * (right - h) + v * (end - right)
  }
  for (let j = z0; j <= z0 + rows; j++)
    for (let i = x0; i <= x0 + cols; i++) {
      const k = 3 * (j * stride + i),
        x = pos[k],
        y = pos[k + 1],
        z = pos[k + 2]
      if (y < 0.12) continue
      // Solid-angle deficit in eight directions. Weight by projected area
      // (sin² of the local horizon angle). Suppress near-flat surface noise.
      let blocked = 0
      for (let d = 0; d < 8; d++) {
        const step = 3 * sector[d],
          a = k + 1
        const slope =
          Math.max(
            0,
            (pos[a + 2 * step] - y - 0.012) / 2,
            (pos[a + 4 * step] - y) / 4,
            (pos[a + 9 * step] - y) / 9,
            (pos[a + 19 * step] - y) / 19,
            (pos[a + 30 * step] - y) / 30,
          ) * inverse[d]
        blocked += (slope * slope) / (1 + slope * slope)
      }
      horizon[k + 2] = blocked * 0.125
      if (!windowPosition) continue
      const wx = windowPosition.x - x,
        wz = windowPosition.z - z
      if (Math.abs(wx) > 10.2 || Math.abs(wz) > 10.2 || wx * 0.95630476 + wz * 0.2923717 > 0.15) continue
      for (let col = 0; col < 2; col++) {
        const side = (col - 0.5) * 0.7555
        const u = (wx + 0.2923717 * side) / dx,
          v = (wz - 0.95630476 * side) / dz
        let limit = 0
        // On a triangular face the height along the segment is affine. Its
        // angle at the receiver is monotone, so only the edges can obstruct
        // more light than their neighbours. The two families of diagonals in
        // this alternating grid lie on odd-valued x+z and x-z lines.
        for (let family = 0; family < 4; family++) {
          const extent = Math.abs(family === 0 ? u : family === 1 ? v : family === 2 ? u + v : u - v)
          const first = family < 2 ? 1 : 1 + ((i + j) & 1),
            period = family < 2 ? 1 : 2
          for (let m = first; m < extent; m += period) {
            const s = m / extent
            limit = Math.max(limit, y + (sample(i + u * s, j + v * s) - y - 0.018) / s)
            if (limit > windowPosition.y + 1) break
          }
          if (limit > windowPosition.y + 1) break
        }
        horizon[k + col] = clamp(limit, 0, windowPosition.y + 1)
      }
    }
  geometry.setAttribute('horizon', new BufferAttribute(horizon, 3))
}
