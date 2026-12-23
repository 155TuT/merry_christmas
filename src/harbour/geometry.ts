import {
  type BufferAttribute,
  type ColorRepresentation,
  type Material,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  Vector3,
} from 'three'

export type HeightField = (x: number, z: number) => number
export type Grid = ReturnType<Batch['grid']>

export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
export const TAU = Math.PI * 2
export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export const smooth = (x: number) => ((x = clamp(x)), x * x * (3 - 2 * x))

export function randomStream(seed: number) {
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Small, repeatable height fields for powder that has settled on uneven boards.
function hash(i: number, j: number) {
  let n = Math.imul(1597334677, i) ^ Math.imul(3812015801, j)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

export function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y)
  const u = smooth(x - i),
    v = smooth(y - j)
  return (
    (1 - v) * ((1 - u) * hash(i, j) + u * hash(i + 1, j)) +
    v * ((1 - u) * hash(i, j + 1) + u * hash(i + 1, j + 1))
  )
}

// One indexed batch per moving rigid body. UV distances are in metres,
// with v along the grain even on oblique strakes, stringers and rafters.
export class Batch {
  readonly positions: number[] = []
  readonly indices: number[] = []
  readonly colors: number[] = []
  readonly uvs: number[] = []
  readonly finishes: number[] = []
  private readonly palette = new Map<ColorRepresentation, Color>()

  vertex(point: Vector3, color: ColorRepresentation, finish: number, u: number, v: number, ao = 1) {
    let rgb = this.palette.get(color)
    if (!rgb) {
      rgb = new Color(color)
      this.palette.set(color, rgb)
    }
    this.positions.push(point.x, point.y, point.z)
    this.colors.push(rgb.r * ao, rgb.g * ao, rgb.b * ao)
    this.uvs.push(u, v)
    this.finishes.push(finish)
    return this.finishes.length - 1
  }

  quad(
    a: Vector3,
    b: Vector3,
    c: Vector3,
    d: Vector3,
    color: ColorRepresentation,
    finish = 0,
    ao = 1,
    shift = 0,
  ) {
    const w = a.distanceTo(b),
      h = a.distanceTo(d)
    const i = this.vertex(a, color, finish, shift, 0, ao)
    this.vertex(b, color, finish, shift + w, 0, ao)
    this.vertex(c, color, finish, shift + w, h, ao)
    this.vertex(d, color, finish, shift, h, ao)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }

  // A single continuous parametric surface, with smooth interpolated normals.
  grid(columns: number, rows: number, sample: (u: number, v: number, i: number, j: number) => void) {
    const first = this.finishes.length
    const start = this.indices.length
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        sample(i / columns, j / rows, i, j)
        if (i && j) {
          const k = first + i + j * (columns + 1)
          this.indices.push(k - columns - 2, k - columns - 1, k, k - columns - 2, k, k - 1)
        }
      }
    }
    return { first, start, columns, rows, end: this.indices.length }
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: ColorRepresentation,
    finish = 0,
    ao = 1,
  ) {
    // Choose the longest edge as the length of the board.
    if (h >= w && h >= d) {
      this.beam(V(x, y - h / 2, z), V(x, y + h / 2, z), w, d, color, finish, ao)
    } else if (w >= d) {
      this.beam(V(x - w / 2, y, z), V(x + w / 2, y, z), d, h, color, finish, ao)
    } else {
      this.beam(V(x, y, z - d / 2), V(x, y, z + d / 2), w, h, color, finish, ao)
    }
  }

  beam(a: Vector3, b: Vector3, width: number, depth: number, color: ColorRepresentation, finish = 0, ao = 1) {
    const along = b.clone().sub(a).normalize()
    const side = Math.abs(along.y) > 0.999 ? V(1, 0, 0) : V(along.z, 0, -along.x).normalize()
    const cross = along.clone().cross(side).normalize()
    const corner = (p: Vector3, x: number, y: number) =>
      p
        .clone()
        .addScaledVector(side, (x * width) / 2)
        .addScaledVector(cross, (y * depth) / 2)
    const cap = (p: Vector3): [Vector3, Vector3, Vector3, Vector3] => [
      corner(p, -1, -1),
      corner(p, 1, -1),
      corner(p, 1, 1),
      corner(p, -1, 1),
    ]
    const base = cap(a),
      end = cap(b)
    const offset = a.x + a.y + a.z
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4
      this.quad(base[i], base[k], end[k], end[i], color, finish, ao, offset)
    }
    this.quad(base[3], base[2], base[1], base[0], color, finish, ao * 0.78)
    this.quad(...end, color, finish, ao * 0.87)
  }

  rod(a: Vector3, b: Vector3, radius: number, color: ColorRepresentation, finish = 0, ao = 1, sides = 8) {
    const axis = b.clone().sub(a).normalize()
    const u = Math.abs(axis.y) > 0.98 ? V(0, 0, 1) : V(0, 1, 0)
    const v = axis.clone().cross(u).normalize()
    u.crossVectors(v, axis).normalize()
    const ring = (theta: number) =>
      u
        .clone()
        .multiplyScalar(radius * Math.cos(theta))
        .addScaledVector(v, radius * Math.sin(theta))
    const length = a.distanceTo(b)
    this.grid(sides, 1, (t, s) => {
      this.vertex(ring(t * TAU).add(s ? b : a), color, finish, t * TAU * radius, s * length, ao)
    })
    for (let r = 0; r < 2; r++) {
      const p = r ? b : a,
        start = this.finishes.length
      for (let i = 0; i < sides; i++) {
        const q = ring(((TAU * i) / sides) * (r ? 1 : -1)).add(p)
        this.vertex(q, color, finish, q.x, q.z, ao * 0.87)
        if (i > 1) this.indices.push(start, start + i - 1, start + i)
      }
    }
  }

  geometry() {
    const geometry = new BufferGeometry<Record<string, BufferAttribute>>()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2))
    geometry.setAttribute('finish', new Float32BufferAttribute(this.finishes, 1))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }

  mesh<M extends Material>(name: string, material: M, shadow = true) {
    const mesh = new Mesh(this.geometry(), material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = shadow
    return mesh
  }
}

// Reconnect selected grids using an integer subset of their full-resolution
// vertices. Border positions and high-resolution normals remain identical.
// Reuse the GL index buffer when quality changes, including after a resize.
export function gridLevels(geometry: BufferGeometry, grids: Grid[]) {
  const index = geometry.index
  if (!index) throw new Error('Detail levels require indexed grids')
  const high = index.array.slice()
  function coarsen(dx: number, dy: number) {
    const output = []
    let cursor = 0
    for (const { first, start, end, columns, rows } of grids) {
      for (; cursor < start; cursor++) output.push(high[cursor])
      const stride = columns + 1
      for (let y = 0; y < rows; y += dy) {
        const height = Math.min(dy, rows - y)
        for (let x = 0; x < columns; x += dx) {
          const width = Math.min(dx, columns - x)
          const a = first + y * stride + x,
            b = a + width
          const c = b + height * stride,
            d = a + height * stride
          output.push(a, b, c, a, c, d)
        }
      }
      cursor = end
    }
    for (; cursor < high.length; cursor++) output.push(high[cursor])
    return high instanceof Uint32Array ? new Uint32Array(output) : new Uint16Array(output)
  }
  const levels = [coarsen(4, 4), coarsen(2, 2), high]
  let current = 2
  geometry.setDrawRange(0, high.length)
  return (level: number) => {
    if (current === level) return
    current = level
    const active = levels[level]
    index.array.set(active)
    index.needsUpdate = true
    geometry.setDrawRange(0, active.length)
  }
}
