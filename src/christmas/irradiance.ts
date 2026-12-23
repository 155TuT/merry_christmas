import type { Coast } from '../coast/index.ts'
import type { Harbour } from '../harbour/index.ts'
import type { createFestiveFir } from './fir.ts'
import type { Gift, makeParcels } from './parcels.ts'
import { BufferAttribute, DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat } from 'three'
import { smooth, clamp } from '../field.ts'
import { type Footprint, firSite, stacks, signedFootprint } from './site.ts'

interface Blocker extends Footprint {
  y: number
  height: number
  levels: number
}

export function supports(catalogue: Gift[]) {
  // Approximate the direct-light shadow of a stack by its slatted body
  // plus the dominant packages. Contact shadows use the actual bottom lid.
  return stacks.flatMap<Blocker>((q) => {
    const gifts = catalogue.filter((g) => g.base === q.style)
    if (q.levels) return [{ ...q, height: q.levels * q.h + Math.max(...gifts.map((g) => g.h)) * 0.78 }]
    return gifts
      .filter((g) => g.y === 0)
      .map((g) => ({
        x: q.x + q.c * g.x + q.s * g.z,
        z: q.z - q.s * g.x + q.c * g.z,
        y: q.y,
        c: Math.cos(g.yaw + q.yaw),
        s: Math.sin(g.yaw + q.yaw),
        w: g.w,
        d: g.d,
        height: g.h + (g.top ? 0 : 0.188),
        levels: 0,
      }))
  })
}

// The 8 cm terrain grid handles broad skylight occlusion. At the point of
// contact a second, centimetre-scale mask resolves each box and basket rim.
function footMask(blockers: Blocker[]) {
  const n = 960,
    density = n / 12,
    data = new Uint8Array(n * n).fill(255)
  for (const q of [...blockers, firSite]) {
    const tree = 'scale' in q
    const cx = (q.x + 14.5) * density,
      cz = (q.z + 23) * density
    const radius = (tree ? 0.89 : 0.25 + Math.hypot(q.w, q.d) * 0.5) * density
    for (let j = Math.max(0, Math.floor(cz - radius)); j < Math.min(n, cz + radius); j++)
      for (let i = Math.max(0, Math.floor(cx - radius)); i < Math.min(n, cx + radius); i++) {
        const x = (i + 0.5) / density - 14.5,
          z = (j + 0.5) / density - 23
        const gap = tree ? Math.hypot(x - q.x, z - q.z) - 0.384 * q.scale : signedFootprint(x, z, q)
        const weight = tree ? 0.62 : q.levels ? 0.42 : 0.56
        data[i + j * n] *= 1 - weight * Math.exp(-Math.max(0, gap) / (tree ? 0.054 : 0.035))
      }
  }
  const mask = new DataTexture(data, n, n, RedFormat)
  mask.name = 'Imprints beneath crates, presents and wicker'
  mask.minFilter = LinearMipmapLinearFilter
  mask.magFilter = LinearFilter
  mask.generateMipmaps = true
  mask.needsUpdate = true
  return mask
}

function radiance(
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  lamps: number[],
  sourceX: number,
  sourceZ: number,
  range: number,
) {
  const dx = x - sourceX,
    dz = z - sourceZ
  const r = dx * dx + dz * dz
  if (r >= range * range) return null
  const weight = 1 - smooth(range * 0.71, range, Math.sqrt(r))
  let red = 0,
    green = 0,
    blue = 0
  for (let k = 0; k < lamps.length; k += 8) {
    const u = lamps[k] - x,
      v = lamps[k + 1] - y,
      w = lamps[k + 2] - z
    if (v < -0.05) continue
    const r2 = u * u + v * v + w * w + 0.14
    const diffuse = Math.max(0, (u * nx + v * ny + w * nz) / Math.sqrt(r2))
    // Foliage absorbs more of the far-side lamps. The eaves use their
    // two outward normals so a row cannot light through the wooden wall.
    const exit = clamp((-u * lamps[k + 6] - w * lamps[k + 7] + 0.32) * 1.03, 0.062, 1)
    const gain = (exit * (0.157 + 0.843 * diffuse)) / r2
    red += gain * lamps[k + 3]
    green += gain * lamps[k + 4]
    blue += gain * lamps[k + 5]
  }
  return [red * weight, green * weight, blue * weight]
}

// CPU quadrature over actual LED positions. One RGB vertex attribute
// keeps the light field stable across snow draw distances and viewpoints.
export function bakeYule(
  coast: Coast,
  harbour: Harbour,
  fir: ReturnType<typeof createFestiveFir>,
  parcels: ReturnType<typeof makeParcels>,
) {
  const { position, normal, cover } = coast.snow.geometry.attributes
  const flux = new Float32Array(position.count * 3)
  const tree: number[] = [],
    roof: number[] = []
  fir.group.updateWorldMatrix(true, false)
  harbour.cabin.updateWorldMatrix(true, false)
  for (const { p, colour, gain } of fir.lights.line.bulbs) {
    const q = p.clone().applyMatrix4(fir.group.matrixWorld)
    const strength = 0.021 * gain
    tree.push(
      q.x,
      q.y,
      q.z,
      colour.r * strength,
      colour.g * strength,
      colour.b * strength,
      q.x - firSite.x,
      q.z - firSite.z,
    )
  }
  for (const [k, { position: p, color, power }] of harbour.garland.bulbs.entries()) {
    const q = p.clone().applyMatrix4(harbour.cabin.matrixWorld)
    const strength = 0.076 * power
    roof.push(
      q.x,
      q.y,
      q.z,
      color.r * strength,
      color.g * strength,
      color.b * strength,
      k < 24 ? -0.29237 : 0.9563,
      k < 24 ? 0.9563 : 0.29237,
    )
  }
  const blockers = supports(parcels.userData.catalogue)
  coast.snow.material.uniforms.uContact.value = footMask(blockers)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i),
      y = position.getY(i)
    if (x < -21 || x > 3 || z < -39 || z > -6 || y < 0.3) continue
    const nx = normal.getX(i),
      ny = normal.getY(i),
      nz = normal.getZ(i)
    const a = radiance(x, y, z, nx, ny, nz, tree, firSite.x, firSite.z, 7.43)
    const b = radiance(x, y, z, nx, ny, nz, roof, -8.9, -26.3, 13.6)
    let treeView = 1,
      visibility = cover.getX(i)
    const dx = firSite.x - x,
      dz = firSite.z - z,
      d2 = dx * dx + dz * dz
    for (const q of blockers) {
      const rx = q.x - x,
        rz = q.z - z
      if (Math.abs(rx) + Math.abs(rz) > 3.32) continue
      if (!q.levels) visibility *= 1 - 0.874 * Math.exp(-Math.max(0, signedFootprint(x, z, q)) * 13.32)
      if (!a) continue
      const u = clamp((rx * dx + rz * dz) / Math.max(0.005, d2))
      const spread = 0.061 + 0.784 * u
      const litY = y + (firSite.y + 1.42 - y) * u
      if (litY > q.y + q.height + spread) continue
      const lateral = signedFootprint(x + u * dx, z + u * dz, q)
      const view = smooth(-spread, spread, Math.max(lateral, litY - q.y - q.height))
      treeView = Math.min(treeView, 0.215 + 0.785 * view)
    }
    cover.setX(i, Math.max(0.062, visibility))
    for (let j = 0; j < 3; j++) flux[3 * i + j] = (a ? a[j] * treeView : 0) + (b ? b[j] : 0)
  }
  const attr = new BufferAttribute(flux, 3)
  coast.snow.geometry.setAttribute('festivalLight', attr)
  coast.shelf.geometry.setAttribute('festivalLight', attr)
  return { tree: tree.length / 8, eaves: roof.length / 8, blockers }
}
