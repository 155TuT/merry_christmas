// Dry stack of split billets. Coordinates are local metres, with the bed on Y=0.
import * as T from 'three'
import type { FireState } from './pulse.ts'
import { woodMaps, sequence } from './log-surface.ts'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const turn = 2 * Math.PI
const blend = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (t: number) => Math.max(0, Math.min(1, t))

// Start, end, radius, orientation of the split face, distance to the split
// as a fraction of radius, load-bearing contacts. A negative id is a bed rest.
const billets = [
  [[-0.266, 0.09, 0.177], [0.254, 0.093, 0.118], 0.057, -1.81, 0.736, [-1, -2]],
  [[-0.286, 0.09, -0.113], [0.274, 0.095, -0.159], 0.053, -1.31, 0.799, [-1, -2]],
  [[-0.176, 0.181, -0.245], [-0.113, 0.178, 0.271], 0.049, 0.69, 0.391, [1, 0]],
  [[0.075, 0.18, -0.293], [0.148, 0.176, 0.251], 0.045, 2.88, 0.572, [1, 0]],
  [[-0.234, 0.252, -0.181], [0.244, 0.25, -0.027], 0.038, 1.99, 0.579, [2, 3]],
  [[0.114, 0.077, 0.292], [-0.15, 0.273, 0.128], 0.033, 0.62, 0.465, [-1, 2]],
] as const

export type LogFrame = ReturnType<typeof frame>
function frame(seed: number, index: number) {
  const [from, to, radius, split, cut, support] = billets[index]
  const rng = sequence(seed + index * 271),
    a = v(...from),
    b = v(...to)
  const axis = b.clone().sub(a).normalize()
  const side = v(axis.z, 0, -axis.x).normalize()
  const up = v().crossVectors(axis, side)
  return {
    a,
    b,
    axis,
    side,
    up,
    index,
    split,
    cut,
    radius,
    support,
    wedge: split + [1.62, -1.3, 1.48, -1.27, 1.49, 1.36][index],
    lip: [0.79, 0.87, 0.69, 0.66, 0.6, 0.65][index],
    phase: rng() * turn,
    angle: rng() * turn,
    skew: rng() - 0.5,
  }
}

function shape(
  wood: LogFrame,
  sheet: ReturnType<typeof woodMaps>['pages'][number],
  quality: string,
  seed: number,
) {
  const { a, b, axis, side, up, split, cut, radius, phase, angle, skew, index } = wood
  const hi = quality === 'high'
  const rings = hi ? 126 : 68,
    segments = hi ? 56 : 32
  const rng = sequence(seed + 9117 + index * 241)
  const xyz: number[] = [],
    uv: number[] = [],
    colors: number[] = [],
    faces: number[] = []
  const seams: [number, number][] = [],
    caps: { start: number; count: number; sign: number }[] = []
  const pt = v()
  function push(p: T.Vector3, x: number, y: number, tint: number) {
    xyz.push(p.x, p.y, p.z)
    uv.push(x, y)
    colors.push(tint, tint, tint)
    return xyz.length / 3 - 1
  }
  const stride = segments + 1
  const edge: { p: T.Vector3; x: number; y: number }[][] = [[], []]
  const S = Math.sin,
    C = Math.cos
  for (let i = 0; i <= rings; i++) {
    const t = i / rings
    const burn = S(Math.PI * t) ** 2
    const bevel = clamp(1 - Math.min(t, 1 - t) * 82)
    const bow = radius * burn
    const origin = a
      .clone()
      .lerp(b, t)
      .addScaledVector(side, bow * skew * 0.31)
      .addScaledVector(up, bow * 0.052 * S(phase + t * 4))
    for (let j = 0; j <= segments; j++) {
      const f = j / segments,
        h = f * turn - Math.PI / 2
      const r0 =
        1 +
        0.033 * S(3 * h + phase + t * 3) +
        0.022 * C(h * 8 - angle + 1.6 * t) +
        0.017 * S(15 * h + phase + S(t * 22)) +
        0.028 * C(2 * h + t * 5)
      const tilt = C(h - split + 0.09 * (t - 0.5))
      const second = C(h - wood.wedge - 0.17 * (t - 0.5))
      const sawn = Math.min(tilt > cut ? cut / tilt : 1, second > wood.lip ? wood.lip / second : 1)
      const erosion = 1 - 0.148 * burn + 0.091 * (0.5 - t) + 0.031 * S(t * 14 + phase)
      const fracture = sheet.relief(t, f)
      const r = radius * (Math.min(sawn, r0) * erosion - 0.043 * bevel) + fracture
      const w =
        0.099 * S(3 * h + angle) +
        0.056 * C(5 * h + phase) +
        0.034 * S(13 * h + angle) +
        0.025 * S(23 * h + 1.3 * angle)
      const burr = 0.37 * w * (1 - 2 * t) + skew * 0.14 * S(h)
      const x = r * C(h),
        y = r * S(h)
      pt.copy(origin)
        .addScaledVector(axis, radius * burr)
        .addScaledVector(side, x)
        .addScaledVector(up, y)
      const [u, z] = sheet.bark(t, f)
      const k = push(pt, u, z, (0.88 + 0.08 * S(h)) * (1 - 0.18 * bevel))
      if (j === segments) seams.push([k - segments, k])
      if (i && j) faces.push(k - stride - 1, k - stride, k, k - stride - 1, k, k - 1)
      if (i === 0 || i === rings) edge[+(i > 0)].push({ p: pt.clone(), x, y })
    }
  }
  // Each sawn face shares its outer edge positions with the bark. Duplicate
  // vertices for a sharp lip, separate cross-grain UVs and end-grain normals.
  for (let end = 0; end < 2; end++) {
    const sign = end ? 1 : -1,
      centre = (end ? b : a).clone().addScaledVector(axis, -sign * 0.052 * radius)
    const n = hi ? 11 : 6
    const start = push(centre, ...sheet.end(end, 0, 0), 0.83)
    caps.push({ start, count: 1 + n * segments, sign })
    const face = (a: number, b: number, c: number) => (end ? faces.push(a, b, c) : faces.push(c, b, a))
    for (let i = 1; i <= n; i++) {
      const q = i / n
      for (let j = 0; j < segments; j++) {
        const { p, x, y } = edge[end][j]
        pt.lerpVectors(centre, p, q)
        const cutMarks = 0.018 * radius * S((33 * x) / radius + phase * q) * q * (1 - q)
        pt.addScaledVector(axis, cutMarks)
        push(pt, ...sheet.end(end, (q * x) / radius, (q * y) / radius), 1 - 0.31 * q ** 7)
      }
      const row = start + 1 + (i - 1) * segments
      for (let j = 0; j < segments; j++) {
        const k = row + j,
          l = row + ((j + 1) % segments)
        if (i === 1) face(start, k, l)
        else {
          face(k - segments, k, l)
          face(k - segments, l, l - segments)
        }
      }
    }
  }

  // Curled bark strips. Use the actual outer vertices so roots cannot float.
  // The rising edge has a dark thickness of its own rather than a flat decal.
  const flakes = hi ? 37 : 17
  const p = v(),
    n = v(),
    q = v()
  for (let m = 0; m < flakes; m++) {
    const i = Math.floor((0.016 + 0.874 * rng()) * rings),
      j = Math.floor(rng() * (segments - 4))
    const k = i * stride + j
    const length = Math.min(rings - i, Math.floor((0.038 + 0.069 * rng()) * rings))
    const width = hi ? 1 + Math.floor(rng() * 3) : 1 + Math.floor(rng() * 2)
    const phi = (turn * (j + 0.5 * width)) / segments - Math.PI / 2
    if (C(phi - split) > cut - 0.02 || C(phi - wood.wedge) > wood.lip - 0.02) continue
    n.copy(side).multiplyScalar(C(phi)).addScaledVector(up, S(phi))
    const lift = (0.0017 + 0.0057 * rng()) * (0.55 + radius * 8)
    const wiggle = (rng() - 0.5) * 0.003
    const dark = 0.58 + 0.38 * rng()
    for (let r = 0; r <= length; r++) {
      const s = r / length
      for (let d = 0; d <= width; d++) {
        const src = k + r * stride + d
        const rise = lift * s * s * (0.64 + (0.36 * d) / width) + 0.00066 * S(s * Math.PI)
        const a = uv[2 * src],
          b = uv[2 * src + 1]
        p.fromArray(xyz, 3 * src).addScaledVector(n, rise - 0.00016)
        q.copy(p).addScaledVector(axis, (wiggle * s * s * d) / width)
        const e = push(q, a, b, dark * (1 - 0.17 * s))
        q.addScaledVector(n, -0.00082)
        push(q, a, b, 0.23)
        const prev = 2 * (width + 1)
        if (r && d) {
          faces.push(e - prev - 2, e - prev, e, e - prev - 2, e, e - 2)
          faces.push(e - prev - 1, e + 1, e - prev + 1, e - prev - 1, e - 1, e + 1)
        }
        if (r && (d === 0 || d === width)) {
          if (d === 0) faces.push(e - prev, e, e + 1, e - prev, e + 1, e - prev + 1)
          else faces.push(e - prev, e + 1, e, e - prev, e - prev + 1, e + 1)
        }
        if (r === length && d) faces.push(e - 2, e, e + 1, e - 2, e + 1, e - 1)
      }
    }
  }
  const g = new T.BufferGeometry()
  for (const [id, data, s] of [
    ['position', xyz, 3],
    ['uv', uv, 2],
    ['color', colors, 3],
  ] as const) {
    g.setAttribute(id, new T.Float32BufferAttribute(data, s))
  }
  g.setIndex(faces)
  return { g, seams, caps }
}

// Depth fields projected onto a 3 mm horizontal lattice. To settle a rigid
// piece on two supports we solve the contact heights along its projected axis.
// Small compression allowances are below the thickness of the flaky bark.
const pitch = 0.003,
  dim = 257
function footprint(g: T.BufferGeometry, a: T.Vector3, b: T.Vector3) {
  const min = new Float32Array(dim * dim).fill(Infinity)
  const max = new Float32Array(dim * dim).fill(-Infinity)
  const { position: p } = g.attributes,
    idx = g.index!.array
  const offset = (dim - 1) / 2
  const station = (x: number, z: number) =>
    ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / ((b.x - a.x) ** 2 + (b.z - a.z) ** 2)
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2]
    const ax = p.getX(a) / pitch + offset,
      az = p.getZ(a) / pitch + offset
    const bx = p.getX(b) / pitch + offset,
      bz = p.getZ(b) / pitch + offset
    const cx = p.getX(c) / pitch + offset,
      cz = p.getZ(c) / pitch + offset
    const inv = 1 / ((bz - cz) * (ax - cx) + (cx - bx) * (az - cz))
    if (!Number.isFinite(inv)) continue
    const hiX = Math.max(ax, bx, cx),
      hiZ = Math.max(az, bz, cz)
    const loX = Math.ceil(Math.min(ax, bx, cx)),
      loZ = Math.ceil(Math.min(az, bz, cz))
    for (let z = loZ; z <= hiZ; z++)
      for (let x = loX; x <= hiX; x++) {
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) * inv
        const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) * inv
        if (u < 0 || w < 0 || u + w > 1) continue
        const y = u * p.getY(a) + w * p.getY(b) + (1 - u - w) * p.getY(c)
        const k = z * dim + x
        min[k] = Math.min(min[k], y)
        max[k] = Math.max(max[k], y)
      }
  }
  return { min, max, station, offset }
}

function settle(wood: LogFrame, { g, seams, caps }: ReturnType<typeof shape>, beds: Float32Array[]) {
  const { a, b, support } = wood
  const { min, max, station, offset } = footprint(g, a, b)
  const { position } = g.attributes
  const t = new Float32Array(min.length),
    cells: number[] = []
  for (let k = 0; k < t.length; k++)
    if (Number.isFinite(min[k])) {
      t[k] = station(((k % dim) - offset) * pitch, (Math.floor(k / dim) - offset) * pitch)
      cells.push(k)
    }
  let y0 = 0,
    y1 = 0
  function touch(id: number) {
    let dy = -Infinity,
      q = 0
    for (const i of cells) {
      if ((id === -1 && t[i] > 0.43) || (id === -2 && t[i] < 0.57)) continue
      const dist = (id < 0 ? 0.039 : beds[id][i] - 0.0019) - min[i] - blend(y0, y1, t[i])
      if (dist > dy) {
        dy = dist
        q = t[i]
      }
    }
    return { dy, q }
  }
  for (let i = 0; i < 4; i++) {
    const l = touch(support[0]),
      r = touch(support[1])
    const slope = (r.dy - l.dy) / (r.q - l.q)
    y0 += l.dy - l.q * slope
    y1 += l.dy + (1 - l.q) * slope
  }
  for (const k of cells) max[k] += blend(y0, y1, t[k])
  beds.push(max)
  for (let i = 0; i < position.count; i++) {
    const q = station(position.getX(i), position.getZ(i))
    position.setY(i, position.getY(i) + blend(y0, y1, q))
  }
  a.y += y0
  b.y += y1
  g.computeVertexNormals()
  const n = g.attributes.normal
  const x = v(),
    y = v()
  for (const [i, j] of seams) {
    x.fromBufferAttribute(n, i).add(y.fromBufferAttribute(n, j)).normalize()
    n.setXYZ(i, x.x, x.y, x.z)
    n.setXYZ(j, x.x, x.y, x.z)
  }
  g.computeBoundingBox()
  g.computeBoundingSphere()
  const axis = b.clone().sub(a).normalize()
  // Deep radial checks belong to the height map. Smooth the cut plane so
  // bevels cannot catch firelight through an otherwise shaded end face.
  for (const { start, count, sign } of caps) {
    for (let i = start; i < start + count; i++) {
      x.fromBufferAttribute(n, i)
        .addScaledVector(axis, 2 * sign)
        .normalize()
      n.setXYZ(i, x.x, x.y, x.z)
    }
  }
  const radius = wood.radius * 0.835
  const inset = radius * 0.81
  return { a: a.clone().addScaledVector(axis, inset), b: b.clone().addScaledVector(axis, -inset), radius }
}

export function buildLogs({ quality = 'high', seed = 20261225 } = {}) {
  const group = new T.Group()
  group.name = 'Campfire · Split firewood'
  const frames = billets.map((_, i) => frame(seed, i))
  const { pages, maps } = woodMaps(frames, quality, seed)
  const beds: Float32Array[] = [],
    volumes: ReturnType<typeof settle>[] = []
  let triangles = 0
  const pieces = frames.map((f, i) => {
    const geo = shape(f, pages[i], quality, seed)
    const volume = settle(f, geo, beds)
    volumes.push(volume)
    const mat = new T.MeshPhysicalMaterial({
      name: 'Campfire · Char and sapwood ' + (i + 1),
      ...maps,
      vertexColors: true,
      metalness: 0,
      roughness: 0.96,
      specularIntensity: 0.23,
      emissive: 0xffffff,
      normalScale: new T.Vector2(0.73, 0.73),
    })
    const m = new T.Mesh(geo.g, mat)
    m.name = 'campfire-log-' + (i + 1)
    m.userData.supportIds = f.support.slice()
    m.castShadow = m.receiveShadow = true
    triangles += geo.g.index!.count / 3
    group.add(m)
    return m
  })
  const metrics = { count: pieces.length, triangles }
  function update(f: Partial<FireState>) {
    const { time = 0, power = 1, heat = 0.5, lift = 0, lean = 0, depth = 0 } = f
    for (let i = 0; i < pieces.length; i++) {
      const m = pieces[i].material
      const flicker = Math.sin(time * 2.1 + i * 0.98) * 0.14 + Math.sin(time * 3.5 + i * 3.1) * 0.05
      const draft = lean * Math.cos(i * 3.6) + depth * Math.sin(i * 3.6)
      m.emissiveIntensity = power * 2.2 * Math.max(0, 0.84 + 0.24 * heat + 0.22 * lift + flicker + draft)
    }
  }
  update({ time: 0, power: 1, heat: 0.5, lift: 0, lean: 0, depth: 0 })
  return { group, update, metrics, volumes }
}
