import * as T from 'three'

// Geometry is built in metres, including surface UVs. Each finished batch
// has its local transform baked in, so one draw can serve a whole weave.
export const TAU = Math.PI * 2
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
export function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let x = Math.imul(s ^ (s >>> 15), s | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

export function noise(seed: number) {
  const rand = random(seed),
    table = Float32Array.from({ length: 65536 }, () => 2 * rand() - 1)
  function at(x: number, y: number) {
    return table[(x & 255) + (y & 255) * 256]
  }
  return (u: number, v: number, s = 1, t = s) => {
    const x = u * s,
      y = v * t,
      i = Math.floor(x),
      j = Math.floor(y)
    const x1 = x - i,
      y1 = y - j,
      a = x1 * x1 * (3 - 2 * x1),
      b = y1 * y1 * (3 - 2 * y1)
    const m = ((i % s) + s) % s,
      n = ((j % t) + t) % t,
      p = (m + 1) % s,
      q = (n + 1) % t
    return (1 - b) * ((1 - a) * at(m, n) + a * at(p, n)) + b * ((1 - a) * at(m, q) + a * at(p, q))
  }
}

export function mapOf(name: string, data: Uint8Array, w: number, h: number, albedo = false) {
  const tex = new T.DataTexture(data, w, h, T.RGBAFormat, T.UnsignedByteType)
  tex.name = name
  tex.flipY = false
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 4
  tex.colorSpace = albedo ? T.SRGBColorSpace : T.NoColorSpace
  tex.needsUpdate = true
  return tex
}

// The scalar height channel is in texel units. The generated normals are
// tangent-space +Y, with the first row at v = 0 on all procedural images.
export function surface(
  name: string,
  w: number,
  h: number,
  fn: (u: number, t: number, i: number, j: number) => [number, number, number, number],
) {
  const rgb = new Uint8ClampedArray(4 * w * h),
    heights = new Float32Array(w * h),
    normals = new Uint8ClampedArray(4 * w * h)
  for (let j = 0, k = 0; j < h; j++)
    for (let i = 0; i < w; i++, k++) {
      const [r, g, b, z] = fn((i + 0.5) / w, (j + 0.5) / h, i, j)
      rgb[k * 4] = r
      rgb[k * 4 + 1] = g
      rgb[k * 4 + 2] = b
      rgb[k * 4 + 3] = 255
      heights[k] = z
    }
  for (let j = 0, k = 0; j < h; j++)
    for (let i = 0; i < w; i++, k++) {
      const x = (heights[j * w + ((i + w - 1) % w)] - heights[j * w + ((i + 1) % w)]) * 0.5
      const y = (heights[((j + h - 1) % h) * w + i] - heights[((j + 1) % h) * w + i]) * 0.5
      const l = 127.5 / Math.sqrt(1 + x * x + y * y)
      normals[k * 4] = 127.5 + x * l
      normals[k * 4 + 1] = 127.5 + y * l
      normals[k * 4 + 2] = 127.5 + l
      normals[k * 4 + 3] = 255
    }
  return {
    map: mapOf(name + ' · dye', new Uint8Array(rgb.buffer), w, h, true),
    normalMap: mapOf(name + ' · grain', new Uint8Array(normals.buffer), w, h),
  }
}

export class Batch {
  p: number[] = []
  n: number[] = []
  uv: number[] = []
  rgb: number[] = []
  index: number[] = []
  vertex(p: T.Vector3, n: T.Vector3, u: number, v: number, c: number | T.Color = 1) {
    const i = this.p.length / 3
    this.p.push(p.x, p.y, p.z)
    this.n.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    if (typeof c === 'number') this.rgb.push(c, c, c)
    else this.rgb.push(c.r, c.g, c.b)
    return i
  }
  face(a: number, b: number, c: number) {
    this.index.push(a, b, c)
  }
  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d)
  }
  push(
    geo: T.BufferGeometry,
    mat4: T.Matrix4,
    shade = 1,
    uv: ((map: T.Vector2, p: T.Vector3, n: T.Vector3) => void) | null = null,
  ) {
    const normalMatrix = new T.Matrix3().getNormalMatrix(mat4)
    const { position, normal, uv: coords } = geo.attributes
    const offset = this.p.length / 3,
      p = new T.Vector3(),
      n = new T.Vector3(),
      map = new T.Vector2()
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i)
      n.fromBufferAttribute(normal, i)
      if (uv) uv(map, p, n)
      else if (coords) map.set(coords.getX(i), coords.getY(i))
      this.vertex(p.applyMatrix4(mat4), n.applyNormalMatrix(normalMatrix), map.x, map.y, shade)
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.index.push(offset + geo.index.getX(i))
    else for (let i = 0; i < position.count; i++) this.index.push(offset + i)
    geo.dispose()
  }
  // Parallel-transported tube. Optional curve basis provides an initial seam.
  cord(points: T.Vector3[], radius: number | ((t: number) => number), sides = 6, shade = 1, repeat = 1) {
    const base = this.p.length / 3
    const axis = new T.Vector3(),
      across = new T.Vector3(0, 1, 0),
      up = new T.Vector3(),
      n = new T.Vector3(),
      p = new T.Vector3()
    for (let i = 0; i < points.length; i++) {
      axis.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(0, i - 1)]).normalize()
      if (Math.abs(axis.dot(across)) > 0.96) across.set(1, 0, 0)
      across.addScaledVector(axis, -axis.dot(across)).normalize()
      up.crossVectors(axis, across).normalize()
      const r = typeof radius === 'function' ? radius(i / (points.length - 1)) : radius
      for (let j = 0; j <= sides; j++) {
        const angle = (TAU * j) / sides
        n.copy(across).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle))
        p.copy(points[i]).addScaledVector(n, r)
        const k = this.vertex(p, n, j / sides, (repeat * i) / (points.length - 1), shade)
        if (j && i) this.quad(k - sides - 2, k - sides - 1, k, k - 1)
      }
    }
    const end = base + (points.length - 1) * (sides + 1)
    for (let j = 1; j < sides - 1; j++) {
      this.face(base, base + j + 1, base + j)
      this.face(end, end + j, end + j + 1)
    }
  }
  mesh(name: string, mat: T.Material, group: T.Group) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    g.setIndex(this.index)
    g.computeBoundingSphere()
    mat.vertexColors = true
    const m = new T.Mesh(g, mat)
    m.name = name
    m.castShadow = m.receiveShadow = true
    group.add(m)
    return m
  }
}
export function poseMatrix(p: T.Vector3, yaw = 0, roll = 0, scale = new T.Vector3(1, 1, 1)) {
  return new T.Matrix4().compose(p, new T.Quaternion().setFromEuler(new T.Euler(0, yaw, roll, 'YXZ')), scale)
}
