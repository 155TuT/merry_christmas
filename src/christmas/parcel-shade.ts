import type { Batch } from '../harbour/geometry.ts'
import {
  type BufferGeometry,
  BufferAttribute,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
} from 'three'
import { type Footprint, signedFootprint } from './site.ts'

export interface Receiver extends Footprint {
  y: number
  h: number
  from: number
  to: number
}

// A 12 mm penumbra at the boundary of each support, then softer loss
// of sky behind the vertical faces. Work in each stack's local space,
// before it is rotated into the world. One atlas serves the whole batch.
export function parcelShade() {
  const cell = 112,
    tiles = 4,
    span = cell * tiles
  const pixels = new Uint8Array(span * span).fill(255),
    rest: number[] = []
  let count = 0
  function stack(batch: Batch, receivers: Receiver[]) {
    for (const base of receivers) {
      const { w, d, y, h, x, z, c, s } = base
      const above = receivers.filter((q) => q !== base && Math.abs(q.y - (y + h)) < 0.006)
      const tile = above.length ? ++count : 0
      if (tile >= tiles * tiles) throw Error('Too many stacked packages')
      const ox = (tile % tiles) * cell,
        oz = Math.floor(tile / tiles) * cell
      const pad = 2,
        res = cell - 2 * pad
      if (tile)
        for (let j = 0; j < cell; j++)
          for (let i = 0; i < cell; i++) {
            const u = ((i + 0.5 - pad) / res - 0.5) * w,
              v = ((j + 0.5 - pad) / res - 0.5) * d
            let shade = 1
            for (const q of above) {
              const gap = Math.max(0, signedFootprint(x + c * u + s * v, z - s * u + c * v, q))
              shade *= 1 - 0.43 * Math.exp(-gap / 0.012) - 0.39 * Math.exp(-gap / Math.min(0.12, 0.36 * q.h))
            }
            pixels[(oz + j) * span + ox + i] = Math.round(255 * shade)
          }
      for (let k = base.from; k < base.to; k++) {
        const a = batch.positions[3 * k] - x,
          b = batch.positions[3 * k + 2] - z,
          alt = batch.positions[3 * k + 1] - y
        const u = 0.5 + (c * a - s * b) / w,
          v = 0.5 + (s * a + c * b) / d
        rest.push((ox + pad + res * u) / span, (oz + pad + res * v) / span, alt, h - alt)
      }
    }
  }
  const map = new DataTexture(pixels, span, span, RedFormat)
  return {
    stack,
    map,
    apply(geometry: BufferGeometry) {
      if (rest.length !== geometry.attributes.position.count * 4) throw Error('Missing parcel coordinates')
      geometry.setAttribute('support', new BufferAttribute(Float32Array.from(rest), 4))
      map.name = 'Occlusion on crate and gift lids'
      map.minFilter = LinearMipmapLinearFilter
      map.magFilter = LinearFilter
      map.generateMipmaps = true
      map.needsUpdate = true
    },
  }
}
