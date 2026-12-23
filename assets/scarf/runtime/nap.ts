import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  MeshPhysicalMaterial,
  DoubleSide,
  Vector3,
  Sphere,
} from 'three'
import type { Drape } from './drape.ts'
import type { Texture } from 'three'
import { randomSequence } from './yarn.ts'

// A sparse layer of tapered wool fibres. They inherit the dye at the actual
// anchor UV, cast no opaque shadows, and only scatter incident scene light.
export function createNap(drape: Drape, dye: Texture | null, fine: boolean, plies: BufferGeometry) {
  const r = randomSequence(12012025)
  const count = fine ? 14600 : 3200
  const extra = fine ? 5100 : 900
  const geometry = new BufferGeometry()
  const pos = new BufferAttribute(new Float32Array(9 * (count + extra)), 3).setUsage(DynamicDrawUsage)
  const norm = new BufferAttribute(new Float32Array(9 * (count + extra)), 3).setUsage(DynamicDrawUsage)
  const uv = new BufferAttribute(new Float32Array(6 * (count + extra)), 2)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('normal', norm)
  geometry.setAttribute('uv', uv)
  const U = drape.segmentsU,
    V = drape.segmentsV,
    cols = U + 1
  const anchors = new Uint32Array((count + extra) * 3)
  const weights = new Float32Array((count + extra) * 7)
  const rim = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    const edge = r() < 0.69
    const align = r() > 0.5 ? 1 : -1
    const u = edge ? (align === 1 ? 1 : 0) : r()
    const v = r(),
      k = Math.min(U - 1, Math.floor(u * U)),
      j = Math.floor(v * V)
    const du = u * U - k,
      dv = v * V - j,
      upper = du + dv > 1
    const p0 = j * cols + k
    anchors[i * 3] = (p0 + (upper ? cols + 1 : 0)) * 3
    anchors[i * 3 + 1] = (p0 + 1) * 3
    anchors[i * 3 + 2] = (p0 + cols) * 3
    for (let h = 0; h < 3; h++) uv.setXY(i * 3 + h, u, v)
    const theta = r() * Math.PI * 2
    const l = (0.00044 + 0.002 * r() ** 2) * (edge ? 1 : 0.72)
    const radius = 0.000044 + 0.000065 * r()
    const angle = r() * Math.PI
    if (edge) {
      rim[i * 2] = Math.cos(angle)
      rim[i * 2 + 1] = align * Math.sin(angle)
    }
    weights.set(
      [
        upper ? 1 - dv : du,
        upper ? 1 - du : dv,
        l * Math.cos(theta) * align * 0.86,
        l * Math.sin(theta),
        l * (0.3 + r() * 0.78),
        radius,
        edge ? drape.thickness * 0.5 : 0,
      ],
      i * 7,
    )
  }
  for (let i = count; i < count + extra; i++) {
    const a = (anchors[i * 3] = Math.floor(r() * plies.attributes.position.count))
    const v = a < plies.attributes.position.count / 2 ? 0.00235 : 0.99765
    for (let h = 0; h < 3; h++) uv.setXY(i * 3 + h, 0.036, v)
    weights.set([0.00008 + r() * 0.00056, 0.00035 + r() * 0.0015, 0.000035 + r() * 0.00006, r() - 0.5], 7 * i)
  }
  const material = new MeshPhysicalMaterial({
    name: 'Wool · loose fibres',
    map: dye || null,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    side: DoubleSide,
    roughness: 0.96,
    specularIntensity: 0.22,
    sheen: 0.78,
    sheenRoughness: 0.85,
    sheenColor: 0xffe9cf,
  })
  material.forceSinglePass = true
  geometry.boundingSphere = new Sphere()
  const p = new Vector3(),
    n = new Vector3(),
    a = new Vector3(),
    b = new Vector3(),
    d = new Vector3(),
    c = new Vector3()
  function update() {
    const points = drape.front.attributes.position.array,
      normals = drape.front.attributes.normal.array
    const pp = pos.array,
      nn = norm.array
    for (let i = 0, k = 0, q = 0; i < count; i++, k += 7, q += 3) {
      const x = anchors[q],
        y = anchors[q + 1],
        z = anchors[q + 2]
      const w = weights[k],
        t = weights[k + 1]
      p.fromArray(points, x)
        .multiplyScalar(1 - w - t)
        .addScaledVector(a.fromArray(points, y), w)
        .addScaledVector(b.fromArray(points, z), t)
      n.fromArray(normals, x)
        .multiplyScalar(1 - w - t)
        .addScaledVector(d.fromArray(normals, y), w)
        .addScaledVector(c.fromArray(normals, z), t)
        .normalize()
      // b-a is a diagonal from the lower-right to the upper-left of the cell.
      b.sub(a).normalize()
      a.crossVectors(b, n).normalize()
      const proj = 2.8 / V,
        span = 0.18 / U
      d.copy(a).multiplyScalar(proj).addScaledVector(b, -span).normalize()
      c.crossVectors(n, d)
      p.addScaledVector(n, -weights[k + 6] + 0.00005)
      if (weights[k + 6]) {
        n.multiplyScalar(rim[i * 2]).addScaledVector(d, rim[i * 2 + 1])
        p.addScaledVector(n, weights[k + 6])
        d.crossVectors(c, n)
      }
      a.copy(d)
        .multiplyScalar(weights[k + 2])
        .addScaledVector(c, weights[k + 3])
        .addScaledVector(n, weights[k + 4])
      b.crossVectors(n, a)
        .normalize()
        .multiplyScalar(weights[k + 5])
      d.copy(p)
        .sub(b)
        .toArray(pp, q * 3)
      d.copy(p)
        .add(b)
        .toArray(pp, q * 3 + 3)
      p.add(a).toArray(pp, q * 3 + 6)
      c.crossVectors(b, a).normalize().lerp(n, 0.33).normalize()
      c.toArray(nn, q * 3)
      c.toArray(nn, q * 3 + 3)
      c.toArray(nn, q * 3 + 6)
    }
    for (let i = count; i < count + extra; i++) {
      const k = 7 * i,
        q = 9 * i,
        source = anchors[3 * i]
      p.fromBufferAttribute(plies.attributes.position, source)
      n.fromBufferAttribute(plies.attributes.normal, source)
      c.set(weights[k + 3], -1, 0)
      b.crossVectors(n, c)
        .normalize()
        .multiplyScalar(weights[k + 2])
      d.copy(p).sub(b).toArray(pp, q)
      d.copy(p)
        .add(b)
        .toArray(pp, q + 3)
      p.addScaledVector(n, weights[k])
        .addScaledVector(c, weights[k + 1])
        .toArray(pp, q + 6)
      n.toArray(nn, q)
      n.toArray(nn, q + 3)
      n.toArray(nn, q + 6)
    }
    pos.needsUpdate = norm.needsUpdate = true
    geometry.boundingSphere!.copy(drape.front.boundingSphere!)
    geometry.boundingSphere!.radius += 0.078
  }
  return { geometry, material, update }
}
