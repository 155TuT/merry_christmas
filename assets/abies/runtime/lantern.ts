import * as T from 'three'
import { Batch, random, TAU, noise, mapOf, clamp, poseMatrix } from './craft.ts'

export const starCenter = Object.freeze([0, 2.357, 0])
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
function paperMaps(seed: number) {
  const n = 256,
    N = noise(seed + 908),
    r = random(seed + 8235)
  const albedo = new Uint8ClampedArray(4 * n * n),
    transmission = new Uint8ClampedArray(4 * n * n)
  const cellulose = new Float32Array(n * n)
  for (let i = 0; i < 2400; i++) {
    const angle = TAU * r(),
      size = 1 + 12 * r() ** 2
    const x = n * r(),
      y = n * r(),
      p = (r() - 0.59) * 0.21
    for (let j = 0; j < size; j++) {
      const u = (x + j * Math.cos(angle) + n) % n,
        w = (y + j * Math.sin(angle) + n) % n
      cellulose[Math.floor(w) * n + Math.floor(u)] += p
    }
  }
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const x = (i + 0.5) / n,
        y = (j + 0.5) / n
      const stripe = Math.abs(x - 0.5)
      const grain =
        0.057 * N(x, y, 9) + 0.048 * N(x, y, 35) + 0.025 * N(x, y, 118) + 0.069 * (r() - 0.5) + cellulose[k]
      const f = 0.941 + grain
      // Perforations admit more of the inner light. No constant white cutout.
      const line = Math.abs(0.5 * (1 - y) - stripe)
      const rim = Math.min(y, line)
      let pierce = 0
      if (y < 0.82 && y > 0.08) {
        const hole = Math.hypot((stripe - 0.27 * (1 - y)) * 0.75, (17 * y - Math.round(17 * y)) / 17)
        pierce = 1 - clamp((hole - 0.0045) * 310)
        const diamond = Math.abs(y - 0.25) * 0.88 + stripe * 0.59
        if (diamond < 0.032) pierce = 1
        const petal = Math.hypot(stripe * 0.66, y - 0.25)
        if (Math.abs(petal - 0.064) < 0.004) pierce = 1
      }
      const ink = 1 - 0.17 * Math.exp(-Math.max(0, rim) * 65) - 0.42 * pierce
      albedo.set([245 * f * ink, 212 * f * ink, 154 * f * ink, 255], k * 4)
      const diff = (0.5 + 0.37 * Math.cos((y - 0.12) * 2)) * f
      const light = diff * (1 - 0.32 * Math.exp(-Math.max(0, rim) * 38)) + 0.46 * pierce
      transmission.set([252 * light, 229 * light + 61 * pierce, 196 * light + 128 * pierce, 255], k * 4)
    }
  return {
    map: mapOf('Laid paper', new Uint8Array(albedo.buffer), n, n, true),
    emissiveMap: mapOf('Light through paper', new Uint8Array(transmission.buffer), n, n, true),
  }
}

// A dodecahedron is a closed support cage. Reconstruct its twelve pentagons,
// then raise each into one folded point, keeping the 30 shared edges unique.
function pentagons() {
  const poly = new T.DodecahedronGeometry(0.108, 0)
  const p = poly.attributes.position,
    faces: { normal: T.Vector3; corners: T.Vector3[] }[] = []
  const rot = new T.Quaternion()
  const a = v(),
    b = v(),
    c = v()
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, i + 1)
    c.fromBufferAttribute(p, i + 2)
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    let f = faces.find((x) => x.normal.dot(normal) > 0.9999)
    if (!f) faces.push((f = { normal, corners: [] }))
    for (const q of [a, b, c])
      if (!f.corners.some((k) => k.distanceToSquared(q) < 1e-12)) f.corners.push(q.clone())
  }
  poly.dispose()
  rot.setFromUnitVectors(faces[0].normal, v(0, 1, 0))
  rot.premultiply(new T.Quaternion().setFromAxisAngle(v(0, 1, 0), 0.362))
  for (const f of faces) {
    const n = f.normal.applyQuaternion(rot)
    const axis = v(1, 0, 0).cross(n).normalize(),
      other = n.clone().cross(axis)
    const angle = (q: T.Vector3) => Math.atan2(q.dot(other), q.dot(axis))
    f.corners.forEach((q) => q.applyQuaternion(rot))
    f.corners.sort((x, y) => angle(x) - angle(y))
  }
  if (faces.length !== 12 || faces.some((f) => f.corners.length !== 5))
    throw new Error('Invalid lantern cage')
  return faces
}
export function buildLantern({ seed = 20261225, quality = 'high' } = {}) {
  const r = random(seed + 416)
  const high = quality === 'high',
    center = v(...starCenter),
    group = new T.Group()
  const paper = new Batch(),
    reed = new Batch(),
    wire = new Batch()
  const baseEdges = new Set<string>(),
    tips: T.Vector3[] = []
  let folded = 0
  for (const f of pentagons()) {
    const length = f.normal.y > 0.98 ? 0.184 : f.normal.y < -0.98 ? 0.115 : 0.174 + r() * 0.012
    const apex = f.normal.clone().multiplyScalar(length).add(center)
    tips.push(apex)
    const tint = 0.88 + 0.12 * r()
    const corners = f.corners.map((q) => q.add(center))
    for (let i = 0; i < 5; i++) {
      const p = corners[i],
        q = corners[(i + 1) % 5]
      const key = p
        .clone()
        .add(q)
        .multiplyScalar(0.5)
        .toArray()
        .map((x) => Math.round(x * 100000))
        .join(',')
      if (!baseEdges.has(key)) {
        baseEdges.add(key)
        reed.cord([p, q], 0.00184, high ? 7 : 5, 0.78 + 0.19 * r())
        const t = q.clone().sub(p).normalize(),
          across = t.clone().cross(f.normal).normalize()
        for (let j = 0; j < 2; j++) {
          const loop = []
          for (let k = 0; k <= 10; k++)
            loop.push(
              p
                .clone()
                .lerp(q, 0.08 + j * 0.022)
                .addScaledVector(across, Math.cos((k * TAU) / 10) * 0.002)
                .addScaledVector(f.normal, Math.sin((k * TAU) / 10) * 0.002),
            )
          wire.cord(loop, 0.00073, high ? 5 : 3, 0.93)
        }
      }
      const n = q.clone().sub(p).cross(apex.clone().sub(p)).normalize()
      const shade = (0.82 + 0.18 * r()) * tint
      const a = paper.vertex(p, n, 0, 0, shade)
      paper.vertex(q, n, 1, 0, shade)
      paper.vertex(apex, n, 0.5, 1, 0.85 * shade)
      paper.face(a, a + 1, a + 2)
      reed.cord([p, apex], 0.00131, high ? 7 : 5, 0.85 + 0.15 * r())
      folded++
    }
    reed.push(new T.SphereGeometry(0.0027, 7, 5), poseMatrix(apex), 0.84)
  }
  // The lower point is shorter and enters the binding on the leader.
  const bottom = tips.find((p) => p.y < center.y - 0.112 && Math.abs(p.x) < 0.003)!
  wire.push(new T.CylinderGeometry(0.008, 0.012, 0.086, 16), poseMatrix(v(0, bottom.y - 0.039, 0)), 0.85)
  for (let i = 0; i < 7; i++)
    wire.push(
      new T.TorusGeometry(0.0115 - i * 0.00048, 0.0013, 6, 16).rotateX(Math.PI / 2),
      poseMatrix(v(0, bottom.y - 0.061 + i * 0.007, 0)),
      0.8 + 0.2 * r(),
    )
  const diffuser = new T.MeshPhysicalMaterial({
    name: 'Paper · translucent folded facets',
    ...paperMaps(seed),
    side: T.DoubleSide,
    roughness: 0.92,
    specularIntensity: 0.32,
    emissive: 0xffab48,
    emissiveIntensity: 0,
  })
  const shell = paper.mesh('abies-star-paper', diffuser, group)
  shell.castShadow = false
  shell.userData.botanical = 'paper'
  const ribs = new T.MeshStandardMaterial({
    name: 'Paper star · straw',
    color: 0xe8bd69,
    roughness: 0.69,
    emissive: 0xffa23a,
  })
  reed.mesh('abies-star-reeds', ribs, group).castShadow = false
  wire.mesh(
    'abies-star-ties',
    new T.MeshStandardMaterial({ name: 'Honey thread', color: 0x83512c, roughness: 0.85 }),
    group,
  )
  const light = new T.PointLight(0xffbb61, 0, 0, 2)
  light.name = 'abies-star-light'
  light.position.copy(center)
  // The paper is the source, not an object lit up by its own point proxy.
  // A zero direct term would still be needed in the built-in PBR shader.
  function setPower(power: number) {
    const q = clamp(power, 0, 2)
    diffuser.emissiveIntensity = 3.44 * q
    ribs.emissiveIntensity = 0.24 * q
    light.intensity = 0.135 * q
  }
  setPower(1)
  return { group, center, light, setPower, facets: folded, edges: baseEdges.size + folded, tips }
}
