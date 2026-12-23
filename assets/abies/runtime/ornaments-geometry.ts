// Parametric meshes for the six decorations. Construction space is millimetres,
// with X along the crown, Y up and Z outwards. Only metre coordinates are stored.
import type { OrnamentContext } from './ornaments.ts'
import {
  type Material,
  type ColorRepresentation,
  BufferGeometry,
  Float32BufferAttribute,
  Color,
  Mesh,
  Vector3,
} from 'three'

export const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
export const PI = Math.PI,
  TAU = 2 * PI
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u
export const at = (p: Vector3, q: Vector3, t: number) => p.clone().lerp(q, t)
export const tint = (c: ColorRepresentation) => new Color(c)
export function random(seed: number) {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let x = Math.imul(state ^ (state >>> 15), state | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

export function arc<T>(count: number, fn: (t: number, i: number) => T) {
  return Array.from({ length: count + 1 }, (_, i) => fn(i / count, i))
}

export function frame(axis: Vector3, hint = v(0, 1, 0)) {
  const n = axis.clone().normalize()
  const a = hint.clone().addScaledVector(n, -n.dot(hint))
  if (a.lengthSq() < 1e-8) {
    a.set(Math.abs(n.x) > 0.9 ? 0 : 1, 0, Math.abs(n.x) > 0.9 ? 1 : 0)
    a.addScaledVector(n, -n.dot(a))
  }
  a.normalize()
  return [a, v().crossVectors(n, a)]
}

export class Batch {
  name: string
  tag: string
  material: Material
  positions: number[]
  colors: number[]
  uv: number[]
  flex: number[]
  index: number[]
  seams: number[]
  ctx!: OrnamentContext
  constructor(name: string, tag: string, material: Material) {
    this.name = name
    this.tag = tag
    this.material = material
    this.positions = []
    this.colors = []
    this.uv = []
    this.flex = []
    this.index = []
    this.seams = []
  }

  get count() {
    return this.positions.length / 3
  }

  vertex(p: Vector3, c: Color, u: number, vv: number, shade = 1) {
    const { site, unit, x, z, flex } = this.ctx
    const a = site.position
    this.positions.push(
      a.x + (x.x * p.x + z.x * p.z) * unit,
      a.y + p.y * unit,
      a.z + (x.z * p.x + z.z * p.z) * unit,
    )
    this.uv.push(u, vv)
    this.colors.push(Math.min(1, c.r * shade), Math.min(1, c.g * shade), Math.min(1, c.b * shade))
    this.flex.push(a.x, a.y, a.z, typeof flex === 'number' ? flex : flex(p))
    return this.count - 1
  }

  quad(a: number, b: number, c: number, d: number, reverse = false) {
    if (reverse) this.index.push(a, d, b, b, d, c)
    else this.index.push(a, b, d, b, c, d)
  }

  // The callback writes a single vertex. Duplicated UV seam vertices keep the
  // same normal, even when opposite ends of a strip have different UVs.
  grid(
    nx: number,
    ny: number,
    write: (u: number, t: number, i: number, j: number) => void,
    reverse = false,
    seam = false,
  ) {
    const start = this.count,
      w = nx + 1
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        write(i / nx, j / ny, i, j)
        if (i && j) {
          const q = start + j * w + i
          this.quad(q - w - 1, q - w, q, q - 1, reverse)
        }
      }
      if (seam) this.seams.push(start + j * w, start + j * w + nx)
    }
    return start
  }

  finish() {
    const geo = new BufferGeometry()
    for (const [name, data, size] of [
      ['position', this.positions, 3],
      ['color', this.colors, 3],
      ['uv', this.uv, 2],
      ['aFlex', this.flex, 4],
    ] as const) {
      geo.setAttribute(name, new Float32BufferAttribute(data, size))
    }
    geo.setIndex(this.index)
    geo.computeVertexNormals()
    const normal = geo.attributes.normal,
      n = v(),
      m = v()
    for (let i = 0; i < this.seams.length; i += 2) {
      const a = this.seams[i],
        b = this.seams[i + 1]
      n.fromBufferAttribute(normal, a).add(m.fromBufferAttribute(normal, b)).normalize()
      normal.setXYZ(a, n.x, n.y, n.z)
      normal.setXYZ(b, n.x, n.y, n.z)
    }
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
    const mesh = new Mesh(geo, this.material)
    mesh.name = this.name
    mesh.castShadow = mesh.receiveShadow = true
    mesh.userData.botanical = this.tag
    mesh.userData.ornament = this.name.split('-')[1]
    return mesh
  }
}

// Ring frames are parallel-transported to prevent cord UVs from flipping.
type Width = number | ((t: number, u: number) => number)
interface TubeOptions {
  hint?: Vector3
  stretch?: number
  cap?: boolean
  twist?: number
  shade?: (t: number, u: number) => number
}
export function tube(
  batch: Batch,
  path: Vector3[],
  radius: Width,
  color: ColorRepresentation,
  sides = 5,
  options: TubeOptions = {},
) {
  const { hint = v(0, 1, 0), stretch = 1, cap = false, twist = 0 } = options
  let guide = hint
  const end = path.length - 1,
    c = color instanceof Color ? color : tint(color)
  let length = 0
  const rings = path.map((p, i) => {
    const dir = path[Math.min(i + 1, end)]
      .clone()
      .sub(path[Math.max(0, i - 1)])
      .normalize()
    const [a, b] = frame(dir, guide)
    guide = a
    if (i) length += path[i - 1].distanceTo(p)
    const r = typeof radius === 'number' ? radius : radius(i / end, i)
    return { a, b, p, r, length }
  })
  const start = batch.grid(
    sides,
    end,
    (u, t, _i, j) => {
      const h = rings[j],
        phi = TAU * (u + twist * t)
      const pos = h.p
        .clone()
        .addScaledVector(h.a, h.r * Math.cos(phi))
        .addScaledVector(h.b, h.r * Math.sin(phi))
      batch.vertex(pos, c, u, h.length / stretch, options.shade?.(t, u) ?? 1)
    },
    false,
    true,
  )
  if (cap) {
    const last = start + end * (sides + 1)
    for (let i = 1; i < sides - 1; i++)
      batch.index.push(start, start + i + 1, start + i, last, last + i, last + i + 1)
  }
}

// A cross-section revolved around local Y. Sections run from top to bottom,
// continuing back along the inside for hollow objects.
export function lathe(
  batch: Batch,
  profile: number[][],
  around: number,
  point: (x: number, y: number, z: number) => Vector3,
  color: ColorRepresentation,
  relief?: (r: number, h: number, phi: number, t: number, j: number) => [number, number, number],
) {
  const c = color instanceof Color ? color : tint(color)
  batch.grid(
    around,
    profile.length - 1,
    (u, t, _i, j) => {
      const [height, r, shade = 1] = profile[j],
        phi = u * TAU
      const [radius, y, shade2] = relief ? relief(r, height, phi, t, j) : [r, height, 1]
      batch.vertex(point(Math.sin(phi) * radius, y, Math.cos(phi) * radius), c, u, t, shade * shade2)
    },
    true,
    true,
  )
}

// Folded strips have separate face and edge vertices. This preserves a crisp,
// narrow selvage without artificially smoothing across the full ribbon width.
interface RibbonOptions {
  shade?: (t: number, u: number) => number
  repeatU?: number
  repeatV?: number
  trim?: number
  closed?: boolean
}
export function ribbon(
  batch: Batch,
  along: number,
  across: number,
  point: (t: number, u: number) => Vector3,
  color: ColorRepresentation,
  thickness: Width,
  opts: RibbonOptions = {},
) {
  const c = color instanceof Color ? color : tint(color)
  const get = (j: number, i: number) => patch[j * (across + 1) + i],
    patch: Vector3[] = []
  const { shade = () => 1, repeatU = 1, repeatV = 1, trim = 1, closed = false } = opts
  for (let j = 0; j <= along; j++)
    for (let i = 0; i <= across; i++) {
      patch.push(point(j / along, (i / across) * 2 - 1))
    }
  const normals = patch.map((_, k) => {
    const j = Math.floor(k / (across + 1)),
      i = k % (across + 1)
    const q = get(j, Math.min(across, i + 1))
      .clone()
      .sub(get(j, Math.max(0, i - 1)))
    const step = get(closed && j === along ? 1 : Math.min(along, j + 1), i)
      .clone()
      .sub(get(closed && !j ? along - 1 : Math.max(0, j - 1), i))
    return q.cross(step).normalize()
  })
  function write(i: number, j: number, sign: number, factor: number, du = 0, dv = 0) {
    const idx = j * (across + 1) + i
    const u = i / across,
      t = j / along
    const width = typeof thickness === 'number' ? thickness : thickness(t, 2 * u - 1)
    const p = patch[idx].clone().addScaledVector(normals[idx], sign * width * 0.5)
    batch.vertex(p, c, (u + du) * repeatU, (t + dv) * repeatV, factor * shade(t, 2 * u - 1))
  }
  for (const sign of [1, -1]) {
    const start = batch.grid(across, along, (_u, _t, i, j) => write(i, j, sign, 1), sign === -1)
    if (closed)
      for (let i = 0; i <= across; i++) batch.seams.push(start + i, start + along * (across + 1) + i)
  }
  for (const i of [0, across])
    batch.grid(
      1,
      along,
      (_u, _t, k, j) => write(i, j, k ? 1 : -1, trim, k ? 0 : i ? -0.036 : 0.036),
      i === across,
    )
  if (!closed)
    for (const j of [0, along]) {
      batch.grid(
        across,
        1,
        (_u, _t, i, k) => write(i, j, k ? 1 : -1, trim, 0, k ? 0 : j ? -0.043 : 0.043),
        j === along,
      )
    }
}

export function winding(
  batch: Batch,
  center: Vector3,
  axis: Vector3,
  radius: number,
  turns: number,
  thickness: number,
  color: ColorRepresentation,
  quality: boolean,
  opts: { hint?: Vector3; span?: number; angle?: number } = {},
) {
  const n = axis.clone().normalize(),
    [a, b] = frame(n, opts.hint)
  const span = opts.span ?? turns * thickness * 1.9
  const path = arc(Math.ceil((quality ? 9 : 6) * turns), (t) => {
    const phi = (opts.angle || 0) + TAU * turns * t
    return center
      .clone()
      .addScaledVector(n, span * (t - 0.5))
      .addScaledVector(a, radius * Math.cos(phi))
      .addScaledVector(b, radius * Math.sin(phi))
  })
  tube(batch, path, thickness, color, quality ? 5 : 4, { stretch: 10, cap: true })
  return path
}
