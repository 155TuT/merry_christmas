import * as T from 'three'
import { type SampleHem, knittedWool, tassels, lightWool } from './knit.ts'
import { snowRadius, neckY } from './snowman-form.ts'

// The larger neck takes three more repeats of the same 30 cm pattern.
const fit = 1.24,
  extra = 3
export const scarfSize = {
  width: 0.18 * fit,
  length: (2.8 + 0.3 * extra) * fit,
  thickness: 0.003 * fit,
  fringe: 0.07 * fit,
}
const { width, length, thickness } = scarfSize
const U = 32,
  V = 448,
  C = U + 1,
  N = C * (V + 1),
  step = length / V
const TAU = Math.PI * 2,
  v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const vectors = (count: number) => Array.from({ length: count }, () => v())
const mix = T.MathUtils.lerp,
  smooth = (a: number, b: number, x: number) => T.MathUtils.smoothstep(x, a, b)

// Once around the back, across both ends, around the back again,
// then tuck the returning end down through the front of the cowl.
// There is just one continuous, double-sided panel from fringe to fringe.
// Local measurements are in millimetres. The extra controls give the
// outward azimuth and the amount of gathering at each change in direction.
function neckArc() {
  const path: T.Vector3[] = [],
    guide: T.Vector3[] = []
  const anchor = (x: number, y: number, z: number, a: number, fold: number, layer = 0) => {
    path.push(v(x, y, z).multiplyScalar(0.001))
    guide.push(v(a, fold, layer))
  }
  anchor(-96, 1106, 365, -0.15, 0.82)
  anchor(-79, 1164, 334, -0.25, 1.22)
  anchor(-96, 1211, 301, -0.35, 1.64)
  anchor(-132, 1248, 253, -0.53, 1.76)
  anchor(-174, 1267, 199, -0.78, 1.6)
  // Unwrap azimuth, so two turns at the same direction can have
  // distinct radii. The right shoulder lifts the return over the rim.
  function shape(a: number) {
    const fold = 1 - smooth(0.44, 0.92, Math.abs(a + TAU - 1.02))
    const tuck = 1 - smooth(0.64, 1.0, Math.abs(a + 2 * TAU - 1.25))
    const wrap = 1 - smooth(0.17, 1.42, Math.abs(a + TAU + 0.06))
    return { fold, tuck, wrap }
  }
  const nape0 = path.length
  for (let i = 0; i <= 126; i++) {
    const a = -1.027 - (i * (2 * TAU - 1.71)) / 126
    const { fold, tuck, wrap } = shape(a)
    const outer = smooth(-0.48, 0.67, -a - TAU)
    const lift = fold * (1 - smooth(0.48, 0.96, a + TAU))
    const drop = tuck * (1 - smooth(0.78, 1.25, a + 2 * TAU))
    const y =
      neckY -
      0.008 +
      0.004 * Math.sin(a + 0.2) +
      0.003 * Math.sin(2 * a) -
      0.046 * fold +
      0.049 * tuck -
      0.003 * wrap +
      0.005 * outer +
      0.036 * lift -
      0.039 * tuck * (1 - smooth(0.74, 1.06, a + 2 * TAU))
    // Pull the lower rim snug against the two ends that pass beneath it.
    const cinch =
      0.01145 * Math.exp(-(((a + TAU + 0.107) / 0.25) ** 2)) +
      0.02636 * Math.exp(-(((a + TAU - 0.263) / 0.215) ** 2))
    const shell =
      0.011 -
      0.0015 * (1 - outer) * (1 - fold) * (1 - wrap) +
      0.036 * outer -
      0.0117 * outer * (1 - tuck) * (1 - wrap)
    const r =
      snowRadius(y, a) -
      cinch +
      shell +
      0.031 * fold +
      0.038 * tuck +
      0.117 * wrap +
      0.033 * lift -
      0.036 * drop
    path.push(v(r * Math.sin(a), y, r * Math.cos(a)))
    guide.push(v(a, 1.14 + 0.64 * fold + 0.59 * tuck + 0.08 * wrap, outer))
  }
  const end = path.length - 1
  anchor(151, 1297, 229, -2 * TAU + 0.51, 1.67)
  anchor(101, 1281, 254, -2 * TAU + 0.34, 1.73)
  anchor(68, 1259, 267, -2 * TAU + 0.22, 1.81)
  anchor(55, 1210, 301, -2 * TAU + 0.19, 1.6)
  anchor(76, 1155, 337, -2 * TAU + 0.17, 1.15)
  anchor(92, 1104, 383, -2 * TAU + 0.18, 0.84)
  const curve = new T.CatmullRomCurve3(path)
  curve.arcLengthDivisions = 2200
  const twists = new T.CatmullRomCurve3(guide, false, 'catmullrom')
  function sample(u: number, out: T.Vector3) {
    const t = curve.getUtoTmapping(u),
      i = t * (path.length - 1)
    twists.getPoint(t, out)
    const layer = smooth(nape0 - 2, nape0 + 2.5, i) * (1 - smooth(end - 1.4, end + 2, i))
    const a = out.x,
      { fold, tuck, wrap } = shape(a)
    return {
      angle: a,
      fold: out.y,
      layer,
      outer: out.z,
      folding: fold + tuck,
      wrap,
      neck: a < -1.5 && a > -3.54,
    }
  }
  return { curve, sample }
}

function clothGeometry() {
  const g = new T.BufferGeometry<Record<string, T.BufferAttribute>>(),
    index: number[] = []
  const uv = new T.BufferAttribute(new Float32Array(4 * N), 2)
  function quad(a: number, b: number, c: number, d: number) {
    index.push(a, b, c, c, b, d)
  }
  for (let j = 0; j <= V; j++)
    for (let i = 0; i <= U; i++) {
      const a = j * C + i
      uv.setXY(a, i / U, j / V)
      uv.setXY(a + N, i / U, j / V)
      if (i < U && j < V) {
        quad(a, a + 1, a + C, a + C + 1)
        quad(a + N, a + C + N, a + 1 + N, a + C + 1 + N)
      }
      if (i === 0 && j < V) quad(a, a + C, a + N, a + C + N)
      if (i === U && j < V) quad(a, a + N, a + C, a + C + N)
      if (j === 0 && i < U) quad(a, a + N, a + 1, a + 1 + N)
      if (j === V && i < U) quad(a, a + 1, a + N, a + 1 + N)
    }
  for (const name of ['position', 'normal'])
    g.setAttribute(name, new T.BufferAttribute(new Float32Array(6 * N), 3).setUsage(T.DynamicDrawUsage))
  g.setAttribute('uv', uv)
  g.setIndex(index)
  g.boundingSphere = new T.Sphere(v(0, 1.0, 0.15), 0.82)
  return g
}

export type SnowmanScarf = ReturnType<typeof createSnowmanScarf>

export function createSnowmanScarf() {
  const group = new T.Group()
  group.name = '金菱与猫耳 · wrapped and tucked scarf'
  const surface = clothGeometry()
  const material = knittedWool(extra)
  const fringe = tassels(fit)
  const cloth = new T.Mesh(surface, material)
  const ply = new T.Mesh(fringe.bundle, fringe.material)
  const knots = new T.Mesh(fringe.knots, fringe.material)
  cloth.name = 'Caramel · continuous knitted panel'
  ply.name = 'Caramel · twisted tassels'
  knots.name = 'Caramel · bound ends'
  cloth.castShadow = cloth.receiveShadow = true
  group.add(cloth, ply, knots)
  const ember = lightWool(material, fringe.material)
  const centre = vectors(V + 1),
    points = vectors(N)
  const { curve, sample } = neckArc()
  const pinned = Math.round(curve.getLength() / step)
  const left = Math.round((V - pinned) * 0.56),
    right = left + pinned
  const rest = curve.getSpacedPoints(pinned),
    foldsAt: ReturnType<typeof sample>[] = [],
    neck: number[] = []
  let used = 0
  for (let j = left; j <= right; j++) {
    centre[j].copy(rest[j - left])
    if (j > left) used += centre[j].distanceTo(centre[j - 1])
    const u = (j - left) / pinned
    foldsAt[j] = sample(u, v())
    if (foldsAt[j].neck) neck.push(j)
  }
  const span = (length - used) / (V - pinned)
  const side = v(),
    along = v(),
    face = v(),
    tmp = v(),
    p = v()
  const roll = new Float32Array(V + 1)
  const { position, normal } = surface.attributes

  function hang(t: number, wind: T.Vector3, speed: number, sign: number) {
    const root = sign < 0 ? left : right
    const count = sign < 0 ? left : V - right
    const frequency = Math.sqrt((1.5 * 9.81) / (count * span))
    // Normal pressure / weight of 0.49 kg per square metre double-knit,
    // with a shorter exposed span on the tucked, right-hand side.
    const drag = ((0.5 * 1.25 * speed) / (0.49 * 9.81)) * (sign < 0 ? 0.93 : 0.8)
    for (let i = 1; i <= count; i++) {
      const j = root + i * sign,
        s = i * span,
        f = i / count
      const bend = smooth(0, 0.135, s)
      const phase = frequency * t - 2.57 * f + 0.26 * sign
      const gust = 1 + 0.24 * Math.sin(1.76 * t - 1.29 * f) + 0.22 * f * Math.sin(phase)
      const air = bend * drag * gust
      // Integrate unit tangents. The first few centimetres are guided by
      // the shoulder. An oblique gust lifts the free hem as it swings.
      const slope = sign < 0 ? 0.56 : 0.44
      // The ball deflects the cross-flow more on the exposed left edge.
      const eddy = 0.065 * Math.sin(phase - 1.23) * wind.z * f
      const dx =
        sign * (0.41 - 0.353 * smooth(0.016, 0.23, s)) + air * ((sign < 0 ? 1.58 : 1.32) * wind.x + eddy)
      const dz = 0.155 + (slope - 0.155) * Math.exp(-s / 0.066) + wind.z * air
      const ds = span / Math.sqrt(dx * dx + dz * dz + 1)
      centre[j].copy(centre[j - sign]).add(tmp.set(dx * ds, -ds, dz * ds))
      roll[j] = bend * (sign * 0.058 + 0.057 * speed * Math.sin(phase - 1.26))
    }
  }

  // Work from the centre wale to both edges. Integrating directions
  // keeps the width of the knitted panel constant through the gathers.
  function section(j: number, time: number, speed: number, fixed: boolean) {
    const q = centre[j],
      d = step * Math.min(j - left, right - j)
    along.subVectors(centre[Math.min(j + 1, V)], centre[Math.max(0, j - 1)]).normalize()
    const info = foldsAt[j]
    const bearing = fixed ? info.angle : j < left ? -0.15 : 0.18
    face.set(Math.sin(bearing), 0, Math.cos(bearing))
    side.crossVectors(along, face).normalize()
    if (roll[j]) side.applyAxisAngle(along, roll[j])
    face.crossVectors(side, along).normalize()
    const folds = fixed ? info.fold : mix(0.85, 0.3, smooth(0, 0.142, -d))
    const pinch = smooth(0.89, 1.55, folds)
    const release = smooth(0, 0.146, -d)
    const phase = mix(
      (0.43 - 0.14 * release) * Math.sin(0.067 * j) +
        release * speed * 0.127 * Math.sin(4.6 * time + j * 0.084),
      1.35 + 0.17 * Math.sin(0.105 * j),
      pinch,
    )
    const turn = smooth(0.015, 0.2, -d) * (0.4 + 0.13 * speed * Math.sin(time * 4.7 + j * 0.105))
    const mid = j * C + U / 2
    points[mid].copy(q)
    for (const dir of [-1, 1])
      for (let i = 1; i <= U / 2; i++) {
        const k = mid + dir * i,
          u = (dir * (i - 0.5)) / U
        const curl = smooth(0.31, 0.5, Math.abs(u)) * turn * dir
        const a =
          curl +
          folds *
            (Math.sin(TAU * 3 * u + phase + 0.16 * Math.sin(0.044 * j + TAU * 1.33 * u)) +
              (1 - pinch) * 0.084 * Math.sin(TAU * u - 0.1 * j))
        const next = points[k],
          prev = points[k - dir],
          l = (dir * width) / U
        next
          .copy(prev)
          .addScaledVector(side, l * Math.cos(a))
          .addScaledVector(face, l * Math.sin(a))
        if (info?.layer > 0) {
          const theta = Math.atan2(q.x, q.z),
            h = width / U
          const rn = Math.hypot(prev.x, prev.z)
          const gather = info.folding
          const slope = (snowRadius(prev.y + 0.005, theta) - snowRadius(prev.y - 0.005, theta)) * 100
          const base = mix((1 - 0.76 * gather) * Math.atan(slope), -0.39, info.wrap)
          const b =
            base +
            (1.1 + 0.572 * gather + 0.04 * info.outer - 0.22 * info.wrap * gather) *
              Math.sin(TAU * 3 * u + 1.46 + 0.32 * Math.sin(1.24 * theta))
          let r = rn + dir * h * Math.sin(b)
          let dy = dir * h * Math.cos(b)
          const lock = (1 - smooth(0.01, 0.91, gather + 0.84 * info.wrap)) * info.layer
          // At the nape, solve for the vertical step whose chord along
          // the snow contour has the length of one strip of knitting.
          if (lock > 0) {
            const crown = Math.sin((TAU * 2.77 * dir * i) / U + 0.54 * Math.cos(theta * 3))
            const rest = Math.hypot(q.x, q.z) - snowRadius(q.y, theta)
            const clearance = rest + (0.00465 + 0.005 * info.outer) * crown
            let lo = 0,
              hi = h
            for (let pass = 0; pass < 7; pass++) {
              const mid = (lo + hi) * 0.5
              const dr = snowRadius(prev.y + dir * mid, theta) + clearance - rn
              if (mid * mid + dr * dr > h * h) hi = mid
              else lo = mid
            }
            const rise = dir * (lo + hi) * 0.5
            r = mix(r, snowRadius(prev.y + rise, theta) + clearance, lock)
            dy = mix(dy, rise, lock)
          }
          tmp.set(Math.sin(theta) * r, prev.y + dy, Math.cos(theta) * r)
          next.lerp(tmp, info.layer).sub(prev).setLength(h).add(prev)
        }
        if (fixed) {
          // The inner ply follows the rolled snow at the nape. Project any
          // blocked step onto its local contour, then re-enforce rest width.
          for (let pass = 0; pass < 22; pass++) {
            const r = Math.hypot(next.x, next.z)
            const min =
              snowRadius(next.y, Math.atan2(next.x, next.z)) +
              0.00545 +
              0.016 * info.layer * info.outer * (1 - info.folding)
            if (r >= min) break
            next.x *= min / r
            next.z *= min / r
            next
              .sub(prev)
              .setLength(width / U)
              .add(prev)
          }
        }
      }
  }
  function publish(j: number) {
    for (let i = 0; i <= U; i++) {
      const k = j * C + i
      side.subVectors(points[k + (i < U ? 1 : 0)], points[k - (i ? 1 : 0)])
      along.subVectors(points[k + (j < V ? C : 0)], points[k - (j ? C : 0)])
      face.crossVectors(side, along).normalize()
      p.copy(points[k]).addScaledVector(face, 0.5 * thickness)
      position.setXYZ(k, p.x, p.y, p.z)
      normal.setXYZ(k, face.x, face.y, face.z)
      p.addScaledVector(face, -thickness)
      position.setXYZ(k + N, p.x, p.y, p.z)
      normal.setXYZ(k + N, -face.x, -face.y, -face.z)
    }
  }
  // Only the free ends move. Keep the nape and tuck on their original
  // snow contacts through all gusts, even after a jump in scene time.
  const calm = v()
  hang(0, calm, 0, -1)
  hang(0, calm, 0, 1)
  for (let j = left; j <= right; j++) section(j, 0, 0, true)
  for (let j = left + 1; j < right; j++) publish(j)
  function drape(t: number, wind: T.Vector3, speed: number) {
    for (const sign of [-1, 1]) {
      hang(t, wind, speed, sign)
      const root = sign < 0 ? left : right
      for (let j = root + sign; j >= 0 && j <= V; j += sign) section(j, t, speed, false)
      for (let j = root; j >= 0 && j <= V; j += sign) publish(j)
    }
    // The heavy collar is static. Upload just the free rows of both plies.
    for (const a of [position, normal]) {
      a.clearUpdateRanges()
      for (const start of [0, N]) {
        a.addUpdateRange(3 * start, 3 * C * (left + 1))
        a.addUpdateRange(3 * (start + C * right), 3 * C * (V - right + 1))
      }
      a.needsUpdate = true
    }
  }
  // Integrate the projected solid angle of nearby folds. The upper rim
  // shades the two loose ends and the inner turn at the back of the neck.
  // Only the fixed rows are occluders, so this is a one-off bake.
  function bakeFolds() {
    const shade = new T.BufferAttribute(new Float32Array(6 * N), 3)
    const offset = v(),
      dir = v(),
      area = (9 * step * width) / (U * Math.PI)
    const neighbours = []
    for (let j = 0; j <= V; j++) {
      neighbours.length = 0
      if (j >= left - 10 && j <= right + 10) {
        for (let row = left + 1; row < right; row += 3) {
          if (Math.abs(row - j) < 20 || centre[row].distanceToSquared(centre[j]) > 0.084) continue
          for (let col = 1; col < U; col += 3) neighbours.push(row * C + col)
        }
      }
      for (let i = 0; i <= U; i++) {
        const k = j * C + i
        dir.fromBufferAttribute(normal, k)
        let inside = 0,
          outside = 0,
          inner = 0,
          outer = 0
        for (const other of neighbours) {
          offset.subVectors(points[other], points[k])
          const d = offset.lengthSq()
          if (d > 0.0324) continue
          const weight = ((1 - smooth(0.004, 0.0324, d)) * area) / ((d + 0.00041) * (d + 0.00041))
          const omega =
            weight *
            offset.dot(dir) *
            Math.abs(
              offset.x * normal.getX(other) + offset.y * normal.getY(other) + offset.z * normal.getZ(other),
            )
          outside += Math.max(0, omega)
          inside -= Math.min(0, omega)
        }
        for (const delta of [-8, -4, 4, 8]) {
          if (i + delta < 0 || i + delta > U) continue
          const h = offset
            .subVectors(points[k + delta], points[k])
            .normalize()
            .dot(dir)
          inner += Math.max(0, h)
          outer += Math.max(0, -h)
        }
        const front = (0.21 + 0.79 / (1 + 1.67 * outside)) * Math.exp(-0.526 * inner)
        const back = (0.21 + 0.79 / (1 + 1.67 * inside)) * Math.exp(-0.526 * outer)
        shade.setXYZ(k, front, front, front)
        shade.setXYZ(k + N, back, back, back)
      }
    }
    surface.setAttribute('color', shade)
    material.vertexColors = true
  }
  const sampleHem: SampleHem = (u, end, anchor, x, y, z) => {
    const i = Math.min(U - 1, Math.floor(u * U)),
      f = u * U - i
    const a = end * V * C + i,
      b = end ? a - C : a + C
    anchor.lerpVectors(points[a], points[a + 1], f)
    x.subVectors(points[a + 1], points[a]).normalize()
    y.lerpVectors(points[b], points[b + 1], f)
      .sub(anchor)
      .multiplyScalar(end ? -1 : 1)
      .normalize()
    z.crossVectors(x, y).normalize()
  }
  function update(seconds: number, localWind: T.Vector3, emberLocal?: T.Vector4) {
    if (emberLocal) ember.copy(emberLocal)
    const speed = localWind.length()
    drape(seconds, localWind, speed)
    fringe.update(sampleHem, seconds, localWind)
  }
  function dispose() {
    for (const obj of [
      material.map,
      material.normalMap,
      fringe.material.normalMap,
      material,
      fringe.material,
      fringe.bundle,
      fringe.knots,
      surface,
    ])
      obj?.dispose()
    group.removeFromParent()
    group.clear()
  }
  update(0, v())
  bakeFolds()
  return { group, cloth, ply, knots, update, dispose, centre, left, right, neck }
}
