import * as THREE from 'three'

export type VectorInput = THREE.Vector3Like | readonly number[] | Float32Array | Float64Array
export interface DrapePose {
  left?: VectorInput
  right?: VectorInput
  wind?: VectorInput
  flat?: boolean
}
export interface DrapeOptions extends DrapePose {
  segmentsU?: number
  segmentsV?: number
  edgeSegments?: number
  thickness?: number
}
export interface Drape {
  front: THREE.BufferGeometry
  back: THREE.BufferGeometry
  edge: THREE.BufferGeometry
  metrics: Metrics
  segmentsU: number
  segmentsV: number
  thickness: number
  update(dt?: number, pose?: DrapePose): Drape
  sample(u: number, v: number, out?: Partial<Sample>): Sample
  dispose(): void
}
export interface Sample {
  position: THREE.Vector3
  normal: THREE.Vector3
  along: THREE.Vector3
  across: THREE.Vector3
}

type Mass = ReturnType<typeof mass>
type Bridge = Mass & { base: THREE.Vector3 }
interface Springs {
  left: Mass
  right: Mass
  center: Bridge
  trial: Bridge
}
type Guide = ReturnType<typeof guides>
interface Metrics {
  length: number
  width: number
  centerLength: number
  tailLength: number
  leftTailLength: number
  rightTailLength: number
  neckDistance: number
  flat: boolean
}

// Allocate scratch storage once, then reuse it for all simulation steps.
function buffers(U: number, V: number, R: number, loop: number[]) {
  const vertices = () => new Float64Array((U + 1) * (V + 1) * 3)
  const row = () => new Float64Array(V + 1)
  const span = () => new Float64Array(85)
  return {
    U,
    V,
    R,
    loop,
    profile: [0, 0],
    positions: vertices(),
    work: vertices(),
    distances: row(),
    push: row(),
    nx: row(),
    ny: row(),
    nz: row(),
    arc: row(),
    top: span(),
    base: span(),
    outer: span(),
    inner: span(),
    frontSlope: span(),
    rearSlope: span(),
  }
}
type Buffers = ReturnType<typeof buffers>

// Scarf-local space in metres. +Y up, +Z toward the wearers' faces.
export const DEFAULT_NECK_Y = 1.42
export const NECK_RADIUS = 0.063
export const TORSO_PROFILE = Object.freeze(
  [
    [0.65, 0.157, 0.115],
    [0.85, 0.175, 0.124],
    [1.04, 0.187, 0.135],
    [1.18, 0.203, 0.135],
    [1.27, 0.208, 0.12],
    [1.302, 0.198, 0.103],
    [1.332, 0.15, 0.087],
    [1.348, 0.079, 0.069],
    [1.355, 0.063, 0.063],
  ].map((p) => Object.freeze(p)),
)

export function torsoRadii(y: number, out = [0, 0]) {
  const profile = TORSO_PROFILE
  let i = profile.length - 1
  while (i > 1 && y < profile[i - 1][0]) i--
  const a = profile[i - 1],
    b = profile[i]
  const t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1)
  out[0] = lerp(a[1], b[1], t)
  out[1] = lerp(a[2], b[2], t)
  return out
}

const PI = Math.PI,
  TAU = 2 * PI,
  V3 = THREE.Vector3
const LENGTH = 2.8,
  WIDTH = 0.18
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (x: number) => ((x = clamp(x, 0, 1)), x * x * (3 - 2 * x))

function setVector(dst: THREE.Vector3, v: VectorInput | undefined, name: string) {
  if (v == null) return
  const [x, y, z] = 'x' in v ? [v.x, v.y, v.z] : v
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new TypeError(name + ' must be a finite Vector3 or [x,y,z] in metres')
  }
  dst.set(x, y, z)
}

function makeSheet(U: number, V: number, back: boolean) {
  const g = new THREE.BufferGeometry()
  const count = (U + 1) * (V + 1),
    uv = new Float32Array(count * 2)
  const idx = new (count > 65535 ? Uint32Array : Uint16Array)(U * V * 6)
  for (let v = 0, k = 0; v <= V; v++)
    for (let u = 0; u <= U; u++) {
      const a = v * (U + 1) + u,
        b = a + 1,
        c = a + U + 1,
        d = c + 1
      uv[2 * a] = u / U
      uv[2 * a + 1] = v / V
      if (u < U && v < V) {
        idx[k++] = a
        idx[k++] = back ? c : b
        idx[k++] = back ? b : c
        idx[k++] = b
        idx[k++] = back ? c : d
        idx[k++] = back ? d : c
      }
    }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  return initGeometry(g, count, back ? 'scarf-back' : 'scarf-front')
}

function initGeometry(g: THREE.BufferGeometry, count: number, name: string) {
  g.name = name
  for (const key of ['position', 'normal']) {
    g.setAttribute(
      key,
      new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage),
    )
  }
  g.boundingBox = new THREE.Box3()
  g.boundingSphere = new THREE.Sphere()
  return g
}

function perimeter(U: number, V: number) {
  const p = []
  for (let i = 0; i < U; i++) p.push(i)
  for (let i = 0; i < V; i++) p.push(i * (U + 1) + U)
  for (let i = U; i > 0; i--) p.push(V * (U + 1) + i)
  for (let i = V; i > 0; i--) p.push(i * (U + 1))
  return p
}

function makeEdge(U: number, V: number, R: number, loop: number[], thickness: number) {
  const g = new THREE.BufferGeometry(),
    P = loop.length,
    count = (R + 1) * P
  const uv = new Float32Array(count * 2)
  const idx = new (count > 65535 ? Uint32Array : Uint16Array)(P * R * 6)
  for (let r = 0, k = 0; r <= R; r++)
    for (let i = 0; i < P; i++) {
      const a = r * P + i,
        b = r * P + ((i + 1) % P),
        c = a + P,
        d = b + P
      const u = (loop[i] % (U + 1)) / U,
        v = Math.floor(loop[i] / (U + 1)) / V
      const inset = (thickness * r) / R
      uv[2 * a] = u === 0 ? inset / WIDTH : u === 1 ? 1 - inset / WIDTH : u
      uv[2 * a + 1] = v === 0 ? inset / LENGTH : v === 1 ? 1 - inset / LENGTH : v
      if (r < R) {
        idx[k++] = a
        idx[k++] = c
        idx[k++] = b
        idx[k++] = b
        idx[k++] = c
        idx[k++] = d
      }
    }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  return initGeometry(g, count, 'scarf-selvedge')
}

// Front bridge -> outer shoulder -> back of neck -> inner shoulder ->
// over the bridge -> chest. The two sides mirror in X. A director, rather
// than a Frenet frame, keeps the ribbon stable through curvature reversals.
// Local x,y,z, reference normal, transverse fold angle.
const WRAP = [
  [0.0, -0.03, 0.083, 0.0, 0.0, 1.0, 1.38],
  [-0.04, -0.028, 0.069, -0.49, 0.0, 0.87, 1.42],
  [-0.068, -0.025, 0.039, -0.88, 0.0, 0.5, 1.4],
  [-0.077, -0.023, 0.0, -1.0, 0.0, 0.0, 1.4],
  [-0.067, -0.021, -0.039, -0.87, 0.0, -0.5, 1.38],
  [-0.039, -0.02, -0.068, -0.5, 0.0, -0.86, 1.34],
  [0.0, -0.019, -0.078, 0.0, 0.0, -1.0, 1.36],
  [0.041, -0.014, -0.068, 0.49, 0.0, -0.87, 1.37],
  [0.076, -0.006, -0.047, 0.87, 0.08, -0.5, 1.41],
  [0.104, 0.005, -0.012, 0.99, 0.26, -0.17, 1.45],
  [0.116, 0.014, 0.03, 0.81, 0.59, 0.0, 1.48],
  [0.114, 0.022, 0.073, 0.37, 0.93, 0.12, 1.48],
  [0.105, 0.024, 0.11, 0.05, 0.99, 0.31, 1.48],
  [0.092, 0.008, 0.143, 0.0, 0.72, 0.7, 1.46],
  [0.078, -0.025, 0.164, 0.03, 0.34, 0.94, 1.39],
  [0.066, -0.066, 0.164, 0.08, 0.02, 1.0, 1.24],
  [0.054, -0.11, 0.154, 0.12, -0.15, 1.0, 1.02],
]

// Centripetal Hermite interpolation, with arc-length reparameterisation.
function interpolate(keys: number[][]) {
  const a = [],
    dt = []
  for (let i = 1; i < keys.length; i++) {
    const p = keys[i - 1],
      q = keys[i]
    dt.push(Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])))
  }
  const last = keys.length - 1
  for (let i = 0; i < last; i++) {
    const p = keys[Math.max(i - 1, 0)],
      b = keys[i],
      c = keys[i + 1],
      d = keys[Math.min(i + 2, last)]
    const ta = dt[Math.max(i - 1, 0)],
      tb = dt[i],
      tc = dt[Math.min(i + 1, last - 1)]
    const m = [],
      n = []
    for (let j = 0; j < b.length; j++) {
      m.push(
        i === 0 ? c[j] - b[j] : (tb * (((b[j] - p[j]) * tb) / ta + ((c[j] - b[j]) * ta) / tb)) / (ta + tb),
      )
      n.push(
        i + 1 === last
          ? c[j] - b[j]
          : (tb * (((c[j] - b[j]) * tc) / tb + ((d[j] - c[j]) * tb) / tc)) / (tb + tc),
      )
    }
    for (let s = 0; s < 8; s++) {
      const u = s / 8,
        v = 1 - u,
        f = u * u * (3 - 2 * u)
      const q = []
      for (let j = 0; j < b.length; j++) q.push(lerp(b[j], c[j], f) + u * v * (v * m[j] - u * n[j]))
      a.push(q)
    }
  }
  a.push(keys[last].slice())
  let length = 0
  a[0].push(0)
  for (let i = 1; i < a.length; i++) {
    const q = a[i],
      p = a[i - 1]
    length += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
    q.push(length)
  }
  return { points: a, length }
}

// Exposed cloth responds as a damped pendulum. Keep inertial displacement
// in scene space instead of binding the free ends rigidly to the neck.
function mass() {
  return { p: new V3(), v: new V3(), target: new V3() }
}
function integrate(
  state: Mass,
  base: THREE.Vector3,
  wind: THREE.Vector3,
  dt: number,
  len: number,
  bridge: boolean,
) {
  const { p, v, target } = state
  const drag = (0.5 * 1.225) / (0.46 * 9.81)
  const factor = len * drag * wind.length()
  target.copy(base)
  target.x += 0.23 * len * Math.tanh((wind.x * 0.28 * factor) / (0.23 * len))
  target.z += 0.46 * len * Math.tanh((wind.z * 1.1 * factor) / (0.46 * len))
  target.y += 0.08 * len * Math.tanh((wind.y * 0.25 * factor) / (0.08 * len))
  if (dt === 0) {
    p.copy(target)
    v.set(0, 0, 0)
    return
  }
  const omega = bridge ? 9 : Math.sqrt((1.5 * 9.81) / len),
    steps = Math.ceil(dt * 120)
  const h = dt / steps,
    loss = Math.exp(-h * omega * (bridge ? 1.32 : 0.92))
  for (let j = 0; j < steps; j++) {
    v.addScaledVector(p, -omega * omega * h)
      .addScaledVector(target, omega * omega * h)
      .multiplyScalar(loss)
    p.addScaledVector(v, h)
  }
}

function addTail(
  rows: number[][],
  offset: number,
  side: number,
  neck: THREE.Vector3,
  len: number,
  state: Mass,
  wind: THREE.Vector3,
  dt: number,
) {
  integrate(state, neck, wind, dt, len, false)
  const dx = 0.24 * len * Math.tanh((state.p.x - neck.x) / (0.24 * len))
  const zLimit = (state.p.z < neck.z ? 0.053 : 0.45) * len
  const dz = zLimit * Math.tanh((state.p.z - neck.z) / zLimit)
  const d = side === 0 ? 1 : -1,
    i0 = side === 0 ? 0 : rows.length - 1
  const start = rows[i0],
    samples = Math.ceil(len / 0.006),
    ds = len / samples
  let x = start[0],
    y = start[1],
    z = start[2]
  const points = []
  for (let i = 1; i <= samples; i++) {
    const t = (i - 0.5) / samples,
      s = t * len,
      a = Math.exp(-s / 0.153)
    const vx =
      -0.236 * d * a +
      (dx / len) * (1 - Math.exp(-s / 0.07)) * 1.2 +
      d * 0.042 * Math.sin(5 * t) +
      (0.06 * d - 0.047) * smooth(t)
    const vz =
      -0.204 * Math.exp(-s / 0.095) +
      (dz / len) * (1 - Math.exp(-s / 0.09)) * 1.28 +
      0.045 * t * t +
      0.025 * Math.sin(9 * t + d)
    x += ds * vx
    y -= ds * Math.sqrt(Math.max(0, 1 - vx * vx - vz * vz))
    z += ds * vz
    const q = smooth(s / Math.min(0.21, len * 0.75))
    const amp = lerp(1.02, 0.38 + 0.048 * d + 0.115 * Math.sin(7 * t + d * 0.7), q)
    points.push([
      x,
      y,
      z,
      d * (0.12 - q * 0.08) + q * (dx * 0.67 - dz * 0.24 + 0.1 * Math.sin(6 * t + d * 1.55)),
      -0.15 * a,
      1,
      amp,
      offset + d * (-i * ds),
    ])
  }
  if (side === 0) rows.unshift(...points.reverse())
  else rows.push(...points)
}

function guides(
  left: THREE.Vector3,
  right: THREE.Vector3,
  wind: THREE.Vector3,
  dt: number,
  springs: Springs,
) {
  // Evaluate the moving bridge on a scratch state. An invalid anchor span
  // must leave both the last successful pose and its velocities intact.
  const knots: number[][] = [],
    center = springs.trial
  center.p.copy(springs.center.p)
  center.v.copy(springs.center.v)
  const distance = left.distanceTo(right)
  const bottom = clamp(0.11 - (distance - 0.62) * 0.14, 0.088, 0.128)
  center.base.copy(left).lerp(right, 0.5)
  integrate(center, center.base, wind, dt, 0.22, true)
  const sy = clamp(center.p.y - center.base.y, -0.028, 0.028)
  const sz = 0.013 * Math.tanh((center.p.z - center.base.z) / 0.013)
  const wrap = (node: THREE.Vector3, side: number) => {
    const d = side === 0 ? 1 : -1
    const order = side === 0 ? [...WRAP].reverse() : WRAP
    for (const [x, y, z, a, b, c, amp] of order) {
      knots.push([node.x + d * x, node.y + y, node.z + z, d * a, b, c, amp])
    }
  }
  wrap(left, 0)
  for (let i = 1; i < 10; i++) {
    const t = i / 10,
      w = 4 * t * (1 - t),
      f = smooth(smooth(t))
    knots.push([
      lerp(left.x, right.x, t),
      lerp(left.y, right.y, f) -
        0.03 +
        (-bottom + 0.03 + sy) * w ** 1.5 -
        0.008 * w * Math.sin(TAU * t) -
        0.042 * w * (1 - w),
      lerp(left.z, right.z, f) + 0.083 + 0.036 * w + sz * w * w,
      0,
      -0.1 * w,
      1,
      1.35 + 0.14 * w - 0.61 * w * w * w,
    ])
  }
  wrap(right, 1)
  const path = interpolate(knots)
  const len = (LENGTH - path.length) * 0.5
  if (!(len >= 0.14)) throw new RangeError('Neck anchors are too far apart for a 2.8 m scarf')
  springs.trial = springs.center
  springs.center = center
  const split = 0.018,
    lenA = len + split,
    lenB = len - split
  for (const p of path.points) p[7] += lenA
  addTail(path.points, lenA, 0, left, lenA, springs.left, wind, dt)
  addTail(path.points, LENGTH - lenB, 1, right, lenB, springs.right, wind, dt)
  return { rows: path.points, len, lenA, lenB }
}

function fillCenters(data: Buffers, matrix: Float64Array, guide: Guide) {
  const { U, V, positions } = data
  const { rows, lenA, lenB } = guide,
    p = new V3(),
    n = new V3(),
    u = new V3(),
    t = new V3()
  let index = 1
  for (let j = 0; j <= V; j++) {
    const s = (LENGTH * j) / V,
      k = j * 7
    while (index < rows.length - 1 && rows[index][7] < s) index++
    const a = rows[index - 1],
      b = rows[index]
    const f = clamp((s - a[7]) / (b[7] - a[7]), 0, 1)
    for (let c = 0; c < 7; c++) matrix[k + c] = lerp(a[c], b[c], f)
  }
  const pitch = WIDTH / U
  for (let j = 0; j <= V; j++) {
    const k = j * 7,
      prev = Math.max(0, j - 1) * 7,
      next = Math.min(V, j + 1) * 7
    p.fromArray(matrix, k)
    t.set(
      matrix[next] - matrix[prev],
      matrix[next + 1] - matrix[prev + 1],
      matrix[next + 2] - matrix[prev + 2],
    ).normalize()
    n.fromArray(matrix, k + 3)
    u.crossVectors(t, n).normalize()
    n.crossVectors(u, t).normalize()
    const center = (j * (U + 1) + U / 2) * 3
    p.toArray(positions, center)
    const amp = matrix[k + 6],
      s = (LENGTH * j) / V,
      d = j <= V / 2 ? 1 : -1
    const arc = d > 0 ? s - lenA : LENGTH - s - lenB
    const draped = 1 - smooth((arc + 0.03) / 0.18)
    const wrapped = smooth((arc - 0.22) / 0.11) * (1 - smooth((arc - 0.63) / 0.113))
    const middle = smooth((arc - 0.53) / 0.118)
    const phase = 0.6 * Math.sin(12.1 * s + 0.56) + 0.28 * Math.cos(22.2 * s - 0.8)
    const freq = 2.19 + 0.19 * Math.sin(11.5 * s)
    const bias = 0.38 * Math.sin(14.5 * s + 0.7) + 0.12 * Math.cos(9.1 * s)
    const crest = smooth((arc + 0.045) / 0.11) * (1 - smooth((arc - 0.19) / 0.107))
    if (middle > 0) {
      // The hanging bridge is allowed to shear in-plane instead of
      // stretching its selvedges around the bottom of the curve.
      u.x *= 1 - 0.6 * middle
      u.normalize()
    }
    let mean = 0
    for (const sign of [-1, 1]) {
      let a = 0,
        b = 0
      for (let i = 1; i <= U / 2; i++) {
        const f = (sign * (i - 0.5)) / U
        const phase2 =
          TAU * freq * f + phase + bias * Math.cos(7 * f - 5 * s) + 0.17 * Math.sin(12 * f + 10 * s)
        let phi = amp * (1 + 0.153 * Math.cos(7.4 * f + 15.1 * s)) * Math.sin(phase2) - 0.36 * draped * f
        if (wrapped > 0) {
          const u = f + 0.5,
            warp =
              (1 - 4 * f * f) *
              (1.4 * Math.sin(10.7 * arc + 1.7 * d) +
                0.66 * Math.cos(4 * f - 13 * arc) +
                0.45 * Math.sin(7 * f + 6 * arc))
          const roll = amp * (1 + 0.18 * Math.sin(TAU * u + 14 * arc + d) + 0.08 * Math.cos(PI * u - 5 * arc))
          const neckAngle = roll * Math.sin(2 * TAU * u + warp) + 0.046 + 0.89 * smooth((u - 0.83) / 0.17)
          phi = lerp(phi, neckAngle, wrapped)
        }
        phi = lerp(phi, -0.72 * sign, 0.91 * crest * smooth((Math.abs(f) - 0.31) / 0.19))
        a += sign * pitch * Math.cos(phi)
        b += sign * pitch * Math.sin(phi)
        mean += b
        const ptr = center + sign * i * 3
        positions[ptr] = p.x + a * u.x + b * n.x
        positions[ptr + 1] = p.y + a * u.y + b * n.y
        positions[ptr + 2] = p.z + a * u.z + b * n.z
      }
    }
    // Roll the lower lip out over the shoulder and tuck the upper lip in
    // toward the neck, independently of the two folds between them.
    const row = j * (U + 1) * 3
    if (wrapped > 0) {
      const end = row + 3 * U
      const x = positions[end] - positions[row],
        y = positions[end + 1] - positions[row + 1],
        z = positions[end + 2] - positions[row + 2]
      const angle = Math.atan2(x * n.x + y * n.y + z * n.z, x * u.x + y * u.y + z * u.z)
      const lean = wrapped * (0.32 + 0.065 * Math.sin(21 * arc + d) - angle)
      const ca = Math.cos(lean) - 1,
        sa = Math.sin(lean)
      for (let i = 0; i <= U; i++) {
        const q = row + 3 * i
        const dx = positions[q] - p.x,
          dy = positions[q + 1] - p.y,
          dz = positions[q + 2] - p.z
        const a = dx * u.x + dy * u.y + dz * u.z,
          b = dx * n.x + dy * n.y + dz * n.z
        const da = a * ca - b * sa,
          db = a * sa + b * ca
        mean += db
        positions[q] += da * u.x + db * n.x
        positions[q + 1] += da * u.y + db * n.y
        positions[q + 2] += da * u.z + db * n.z
      }
    }
    // Recenter transverse folds on their neutral axis before contact.
    mean *= 0.95 / (U + 1)
    for (let i = 0; i <= U; i++) {
      const ptr = row + i * 3
      positions[ptr] -= mean * n.x
      positions[ptr + 1] -= mean * n.y
      positions[ptr + 2] -= mean * n.z
    }
  }
}

// Restore the longitudinal material coordinates after contact. Sample all
// columns when measuring local strain to avoid piling up texels at a fold.
function materialLength(data: Buffers, metrics: Metrics, guide: Guide) {
  const { U, V, positions: p, work, distances } = data
  const stride = (U + 1) * 3
  for (let j = 0; j <= V; j++) {
    const i0 = j * stride
    const k0 = j === 0 ? i0 : i0 - stride,
      k1 = j === V ? i0 : i0 + stride
    for (let i = 0; i < stride; i++) work[i0 + i] = 0.25 * (p[k0 + i] + 2 * p[i0 + i] + p[k1 + i])
  }
  let length = 0,
    total = 0
  distances[0] = 0
  for (let j = 1; j <= V; j++) {
    let section = 0
    for (let i = 0; i <= U; i++) {
      const k = j * stride + i * 3
      const dx = work[k] - work[k - stride],
        dy = work[k + 1] - work[k + 1 - stride],
        dz = work[k + 2] - work[k + 2 - stride]
      const ds = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (i === U / 2) length += ds
      section += ds
    }
    total += section / (U + 1)
    distances[j] = total
  }
  // Replacing the smooth bends with short chords loses length at order ds².
  // The 22 m⁻¹ coefficient is calibrated for both collar loops at 224–280 rows.
  const chordLoss = 22 * (LENGTH / V) ** 2
  const cut = (length - LENGTH - chordLoss) * 0.5
  let idx = 1
  for (let j = 0; j <= V; j++) {
    const s = cut + ((total - 2 * cut) * j) / V
    while (idx < V && distances[idx] < s) idx++
    const a = (idx - 1) * stride,
      b = a + stride
    const t = (s - distances[idx - 1]) / (distances[idx] - distances[idx - 1])
    for (let i = 0; i < stride; i++) p[j * stride + i] = lerp(work[a + i], work[b + i], t)
  }
  let measured = 0
  for (let k = U * 1.5 + stride; k < p.length; k += stride) {
    const x = p[k] - p[k - stride],
      y = p[k + 1] - p[k + 1 - stride],
      z = p[k + 2] - p[k + 2 - stride]
    measured += Math.sqrt(x * x + y * y + z * z)
  }
  metrics.centerLength = measured
  const distanceAt = (s: number) => {
    const f = (s / LENGTH) * V,
      i = Math.floor(f)
    return lerp(distances[i], distances[i + 1], f - i)
  }
  const scale = LENGTH / (total - 2 * cut)
  metrics.leftTailLength = (distanceAt(guide.lenA) - cut) * scale
  metrics.rightTailLength = (total - distanceAt(LENGTH - guide.lenB) - cut) * scale
  metrics.tailLength = (metrics.leftTailLength + metrics.rightTailLength) * 0.5
}

// Distribute a point load across neighbouring sections (the finite bending
// length of the wool) without dropping a section below its contact limit.
function support(values: Float64Array, V: number, falloff: number) {
  const slope = (falloff * LENGTH) / V
  for (let i = 1; i <= V; i++) values[i] = Math.max(values[i], values[i - 1] - slope)
  for (let i = V - 1; i >= 0; i--) values[i] = Math.max(values[i], values[i + 1] - slope)
  for (let pass = 0; pass < 4; pass++) {
    let a = values[0]
    for (let i = 1; i < V; i++) {
      const b = values[i]
      values[i] = Math.max(b, (a + 2 * b + values[i + 1]) * 0.25)
      a = b
    }
  }
}

function insideBody(x: number, y: number, z: number, margin: number, profile: number[]) {
  torsoRadii(y + DEFAULT_NECK_Y - margin, profile)
  const rx = profile[0] + margin,
    rz = profile[1] + margin
  return (x * x) / (rx * rx) + (z * z) / (rz * rz) < 1
}

function seat(
  data: Buffers,
  matrix: Float64Array,
  guide: Guide,
  left: THREE.Vector3,
  right: THREE.Vector3,
  halfT: number,
) {
  const { U, V, positions: p, profile, push, nx, ny, nz, arc } = data
  const stride = (U + 1) * 3,
    margin = halfT + 0.0017,
    r2 = (NECK_RADIUS + margin + 0.0009) ** 2
  // Tighten against the cylindrical part first. Project the whole cross
  // section so that contact does not flatten individual rib crests.
  for (let j = 0; j <= V; j++) {
    const node = j <= V / 2 ? left : right
    const s = (LENGTH * j) / V
    arc[j] = j <= V / 2 ? s - guide.lenA : LENGTH - s - guide.lenB
    const x = matrix[j * 7] - node.x,
      z = matrix[j * 7 + 2] - node.z
    const inv = 1 / Math.sqrt(x * x + z * z)
    const a = (nx[j] = x * inv),
      b = (nz[j] = z * inv)
    let t = 0
    if (arc[j] > 0.2 && arc[j] < 0.78) {
      for (let q = j * stride; q < (j + 1) * stride; q += 3) {
        const dx = p[q] - node.x,
          dz = p[q + 2] - node.z
        const cross = dx * b - dz * a,
          axial = dx * a + dz * b
        if (cross * cross < r2) t = Math.max(t, Math.sqrt(r2 - cross * cross) - axial)
      }
    }
    push[j] = t
  }
  support(push, V, 0.27)
  for (let j = 0; j <= V; j++) {
    const a = nx[j] * push[j],
      b = nz[j] * push[j]
    const shoulder = smooth((arc[j] - 0.25) / 0.09) * (1 - smooth((arc[j] - 0.56) / 0.13))
    const dy = -0.011 * shoulder
    for (let q = j * stride; q < (j + 1) * stride; q += 3) {
      p[q] += a
      p[q + 1] += dy
      p[q + 2] += b
    }
  }
  // Find the smallest lift along a contact direction that rotates from
  // chest normal to shoulder normal. The torso is an elliptical loft.
  for (let j = 0; j <= V; j++) {
    const node = j <= V / 2 ? left : right
    const up = smooth((arc[j] - 0.22) / 0.075) * (1 - smooth((arc[j] - 0.57) / 0.137))
    const a = (ny[j] = Math.sin((up * PI) / 2)),
      b = (nz[j] = Math.cos((up * PI) / 2))
    let t = 0
    for (let q = j * stride; q < (j + 1) * stride; q += 3) {
      const x = p[q] - node.x,
        y = p[q + 1] - node.y,
        z = p[q + 2] - node.z
      if (
        y > -0.055 ||
        Math.abs(x) > 0.218 ||
        z > 0.144 ||
        !insideBody(x, y + t * a, z + t * b, margin, profile)
      )
        continue
      let lo = t,
        hi = 0.18
      for (let n = 0; n < 10; n++) {
        const m = (lo + hi) / 2
        if (insideBody(x, y + m * a, z + m * b, margin, profile)) lo = m
        else hi = m
      }
      t = hi
    }
    push[j] = t
  }
  support(push, V, 0.3)
  for (let j = 0; j <= V; j++) {
    const a = ny[j] * push[j],
      b = nz[j] * push[j]
    for (let q = j * stride; q < (j + 1) * stride; q += 3) {
      p[q + 1] += a
      p[q + 2] += b
    }
  }
}

// At each shoulder a tail crosses in front of, then over, the shared
// bridge. Resolve the two layers by projecting onto a local YZ envelope.
function separate(data: Buffers, left: THREE.Vector3, right: THREE.Vector3, thickness: number) {
  const { U, V, positions: p, push, ny, nz, arc, top, base, outer, inner, frontSlope, rearSlope } = data
  const stride = (U + 1) * 3,
    gap = thickness + 0.009,
    step = 0.005,
    diagonal = gap * Math.SQRT2
  push.fill(0)
  ny.fill(0)
  nz.fill(0)
  for (const side of [0, 1]) {
    const cx = side ? right.x : left.x,
      sign = side ? -1 : 1
    const ja = side ? Math.floor(V / 2) + 1 : 0,
      jb = side ? V + 1 : Math.floor(V / 2) + 1
    top.fill(-2)
    base.fill(2)
    outer.fill(-2)
    inner.fill(2)
    frontSlope.fill(-2)
    rearSlope.fill(-2)
    const node = side ? right : left
    for (let j = ja; j < jb; j++) {
      if (arc[j] < 0.58) continue
      const fade = Math.max(0.65 - arc[j], 0) ** 2 / 0.02
      for (let q = j * stride; q < (j + 1) * stride; q += 3) {
        const f = ((p[q] - cx) * sign) / step + 20,
          bin = Math.floor(f)
        const y = p[q + 1] - node.y,
          z = p[q + 2] - node.z
        // Splat onto neighbouring bins with a smooth contact kernel.
        // A nearest bin would pop when one neck moves by a fraction of a mm.
        for (let i = Math.max(0, bin - 6); i < Math.min(top.length, bin + 8); i++) {
          const loss = 0.00135 * (i - f) ** 2 + fade
          top[i] = Math.max(top[i], y - loss)
          base[i] = Math.min(base[i], y + loss)
          outer[i] = Math.max(outer[i], z - loss)
          inner[i] = Math.min(inner[i], z + loss)
          frontSlope[i] = Math.max(frontSlope[i], y + z - loss)
          rearSlope[i] = Math.max(rearSlope[i], y - z - loss)
        }
      }
    }
    for (let j = ja; j < jb; j++) {
      const s = arc[j]
      if (s < -0.34 || s > 0.35) continue
      const angle = 0.5 * PI * (smooth((s - 0.052) / 0.11) + smooth((s - 0.156) / 0.091))
      const a = (ny[j] = Math.sin(angle))
      const b = (nz[j] = Math.cos(angle))
      let t = 0
      for (let q = j * stride; q < (j + 1) * stride; q += 3) {
        const x = ((p[q] - cx) * sign) / step + 20,
          i = Math.floor(x),
          f = x - i
        if (i < 0 || i + 1 >= top.length) continue
        const y = p[q + 1] - node.y,
          z = p[q + 2] - node.z
        const yy = lerp(top[i], top[i + 1], f) + gap - y
        const zz = lerp(outer[i], outer[i + 1], f) + gap - z
        const zi = z - lerp(inner[i], inner[i + 1], f) + gap
        const fp = lerp(frontSlope[i], frontSlope[i + 1], f) + diagonal - y - z
        const rp = lerp(rearSlope[i], rearSlope[i + 1], f) + diagonal - y + z
        if (Math.min(yy, zz, zi, fp, rp) <= 0) continue
        const weight = smooth((y - lerp(base[i], base[i + 1], f) + 0.032) / 0.021)
        const limit = Math.min(
          yy / Math.max(a, 0.1),
          zz / Math.max(b, 0.1),
          zi / Math.max(-b, 0.1),
          fp / Math.max(a + b, 0.1),
          rp / Math.max(a - b, 0.1),
        )
        t = Math.max(t, weight * limit)
      }
      push[j] = Math.min(t, 0.064)
    }
  }
  support(push, V, 0.33)
  for (let j = 0; j <= V; j++) {
    const a = ny[j] * push[j],
      b = nz[j] * push[j]
    const node = j <= V / 2 ? left : right
    let load = 0
    for (let q = j * stride; q < (j + 1) * stride; q += 3) {
      p[q + 1] += a
      p[q + 2] += b
      // Leave room for a jaw starting 65 mm above the collar anchor.
      const y = p[q + 1] - node.y
      if (y > 0.06) {
        const radius = Math.sqrt((p[q] - node.x) ** 2 + (p[q + 2] - node.z) ** 2)
        load = Math.max(load, y - 0.06 - 0.95 * Math.max(0, radius - 0.112))
      }
    }
    push[j] = load
  }
  support(push, V, 0.21)
  for (let j = 0; j <= V; j++)
    if (push[j] > 0) {
      const floor = (j <= V / 2 ? left : right).y - 0.01
      for (let q = j * stride; q < (j + 1) * stride; q += 3) {
        p[q + 1] -= push[j] * smooth((p[q + 1] - floor) / 0.062)
      }
    }
}

function sheets(
  data: Buffers,
  front: THREE.BufferGeometry,
  back: THREE.BufferGeometry,
  edge: THREE.BufferGeometry,
  halfT: number,
) {
  const { U, V, positions: p, loop, R } = data,
    cols = U + 1
  const P = loop.length,
    step = cols * 3
  const a = front.attributes.position.array,
    b = back.attributes.position.array
  const n = front.attributes.normal.array,
    bn = back.attributes.normal.array
  let x0 = Infinity,
    y0 = x0,
    z0 = x0,
    x1 = -Infinity,
    y1 = x1,
    z1 = x1
  for (let j = 0, k = 0; j <= V; j++)
    for (let i = 0; i <= U; i++, k += 3) {
      const l = i > 0 ? k - 3 : k,
        r = i < U ? k + 3 : k,
        h = j > 0 ? k - step : k,
        t = j < V ? k + step : k
      const ux = p[r] - p[l],
        uy = p[r + 1] - p[l + 1],
        uz = p[r + 2] - p[l + 2]
      const vx = p[t] - p[h],
        vy = p[t + 1] - p[h + 1],
        vz = p[t + 2] - p[h + 2]
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      n[k] = nx * inv
      n[k + 1] = ny * inv
      n[k + 2] = nz * inv
      for (let q = k; q < k + 3; q++) {
        bn[q] = -n[q]
        a[q] = p[q] + halfT * n[q]
        b[q] = p[q] - halfT * n[q]
      }
      x0 = Math.min(x0, p[k])
      y0 = Math.min(y0, p[k + 1])
      z0 = Math.min(z0, p[k + 2])
      x1 = Math.max(x1, p[k])
      y1 = Math.max(y1, p[k + 1])
      z1 = Math.max(z1, p[k + 2])
    }
  const e = edge.attributes.position.array,
    en = edge.attributes.normal.array
  const prev = new V3(),
    next = new V3(),
    tangent = new V3(),
    N = new V3(),
    out = new V3()
  for (let i = 0; i < P; i++) {
    const k = loop[i] * 3
    prev.fromArray(p, loop[(i + P - 1) % P] * 3)
    next.fromArray(p, loop[(i + 1) % P] * 3)
    N.fromArray(n, k)
    tangent.subVectors(next, prev).normalize()
    out.crossVectors(tangent, N).normalize()
    for (let r = 0; r <= R; r++) {
      const q = (r * P + i) * 3,
        angle = (r * PI) / R
      const ca = Math.cos(angle),
        sa = Math.sin(angle)
      en[q] = ca * N.x + sa * out.x
      en[q + 1] = ca * N.y + sa * out.y
      en[q + 2] = ca * N.z + sa * out.z
      for (let d = 0; d < 3; d++) e[q + d] = p[k + d] + en[q + d] * halfT
    }
  }
  for (const mesh of [front, back, edge]) {
    mesh.attributes.position.needsUpdate = true
    mesh.attributes.normal.needsUpdate = true
    const box = mesh.boundingBox!
    box.min.set(x0, y0, z0)
    box.max.set(x1, y1, z1)
    box.expandByScalar(halfT + 0.00001).getBoundingSphere(mesh.boundingSphere!)
  }
}

/** Build three metre-scale, indexed geometries. No lights, renderer or scene objects. */
export function createDrape(options: DrapeOptions = {}): Drape {
  const U = options.segmentsU ?? 40,
    V = options.segmentsV ?? 280,
    R = options.edgeSegments ?? 4
  const thickness = options.thickness ?? 0.003,
    halfT = thickness / 2
  if (
    !Number.isInteger(U) ||
    U % 2 ||
    U < 16 ||
    U > 192 ||
    !Number.isInteger(V) ||
    V < 120 ||
    V > 1792 ||
    !Number.isInteger(R) ||
    R < 2 ||
    R > 12 ||
    !Number.isFinite(thickness) ||
    thickness < 0.0005 ||
    thickness > 0.006
  )
    throw new RangeError('Invalid scarf tessellation or thickness')
  const loop = perimeter(U, V)
  const front = makeSheet(U, V, false),
    back = makeSheet(U, V, true),
    edge = makeEdge(U, V, R, loop, thickness)
  const data = buffers(U, V, R, loop)
  const matrix = new Float64Array((V + 1) * 7)
  const left = new V3(-0.31, DEFAULT_NECK_Y, 0),
    right = new V3(0.31, DEFAULT_NECK_Y, 0),
    wind = new V3()
  const nextLeft = new V3(),
    nextRight = new V3(),
    nextWind = new V3()
  const springs = {
    left: mass(),
    right: mass(),
    center: { ...mass(), base: new V3() },
    trial: { ...mass(), base: new V3() },
  }
  const metrics = {
    length: LENGTH,
    width: WIDTH,
    centerLength: LENGTH,
    tailLength: 0,
    leftTailLength: 0,
    rightTailLength: 0,
    neckDistance: 0,
    flat: false,
  }
  const temp = new V3()
  let disposed = false
  function sample(u: number, v: number, out: Partial<Sample> = {}) {
    const x = clamp(u, 0, 1) * U,
      y = clamp(v, 0, 1) * V,
      i = Math.min(U - 1, Math.floor(x)),
      j = Math.min(V - 1, Math.floor(y))
    const a = (j * (U + 1) + i) * 3,
      b = a + 3,
      c = a + (U + 1) * 3,
      d = c + 3
    const du = x - i,
      dv = y - j,
      upper = du + dv > 1
    const q = upper ? d : a,
      wb = upper ? 1 - dv : du,
      wc = upper ? 1 - du : dv
    const p = front.attributes.position.array,
      n = front.attributes.normal.array
    const position = (out.position ??= new V3()),
      normal = (out.normal ??= new V3())
    const along = (out.along ??= new V3()),
      across = (out.across ??= new V3())
    position
      .fromArray(p, q)
      .multiplyScalar(1 - wb - wc)
      .addScaledVector(temp.fromArray(p, b), wb)
      .addScaledVector(temp.fromArray(p, c), wc)
    normal
      .fromArray(n, q)
      .multiplyScalar(1 - wb - wc)
      .addScaledVector(temp.fromArray(n, b), wb)
      .addScaledVector(temp.fromArray(n, c), wc)
      .normalize()
    along
      .fromArray(p, c)
      .sub(temp.fromArray(p, a))
      .multiplyScalar(1 - du)
      .addScaledVector(temp.fromArray(p, d), du)
      .addScaledVector(temp.fromArray(p, b), -du)
      .normalize()
    across
      .fromArray(p, b)
      .sub(temp.fromArray(p, a))
      .multiplyScalar(1 - dv)
      .addScaledVector(temp.fromArray(p, d), dv)
      .addScaledVector(temp.fromArray(p, c), -dv)
      .normalize()
    return out as Sample
  }
  function update(dt = 0, pose: DrapePose = {}) {
    if (disposed) throw new Error('Scarf drape already disposed')
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Expected non-negative delta time in seconds')
    setVector(nextLeft.copy(left), pose.left, 'left')
    setVector(nextRight.copy(right), pose.right, 'right')
    setVector(nextWind.copy(wind), pose.wind, 'wind')
    const flat = pose.flat ?? metrics.flat
    if (flat) {
      for (let j = 0, k = 0; j <= V; j++)
        for (let i = 0; i <= U; i++) {
          data.positions[k++] = (i / U - 0.5) * WIDTH
          data.positions[k++] = (j / V - 0.5) * LENGTH
          data.positions[k++] = 0
        }
      metrics.centerLength = LENGTH
      metrics.tailLength = metrics.leftTailLength = metrics.rightTailLength = 0
    } else {
      if (nextRight.x - nextLeft.x < 0.43)
        throw new RangeError('Left and right neck anchors need at least 0.43 m horizontal separation')
      const guide = guides(nextLeft, nextRight, nextWind, metrics.flat ? 0 : Math.min(dt, 0.12), springs)
      fillCenters(data, matrix, guide)
      seat(data, matrix, guide, nextLeft, nextRight, halfT)
      separate(data, nextLeft, nextRight, thickness)
      materialLength(data, metrics, guide)
    }
    left.copy(nextLeft)
    right.copy(nextRight)
    wind.copy(nextWind)
    metrics.flat = flat
    metrics.neckDistance = left.distanceTo(right)
    sheets(data, front, back, edge, halfT)
    return api
  }
  function dispose() {
    if (disposed) return
    disposed = true
    front.dispose()
    back.dispose()
    edge.dispose()
  }
  const api: Drape = {
    front,
    back,
    edge,
    metrics,
    update,
    sample,
    dispose,
    segmentsU: U,
    segmentsV: V,
    thickness,
  }
  return update(0, options)
}
