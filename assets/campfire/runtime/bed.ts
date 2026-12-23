import * as T from 'three'
import { ashSurface, bedSurface, clamp, sequence, smooth } from './bed-surface.ts'

const TAU = 2 * Math.PI
const vertex = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const tint = (r: number, g = r, b = r) => new T.Color().setRGB(clamp(r), clamp(g), clamp(b))

class Batch {
  p: number[] = []
  uv: number[] = []
  color: number[] = []
  index: number[] = []
  add(x: number, y: number, z: number, u: number, v: number, shade: T.Color) {
    const k = this.p.length / 3
    this.p.push(x, y, z)
    this.uv.push(u, v)
    this.color.push(shade.r, shade.g, shade.b)
    return k
  }
  join(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d)
  }
  build(group: T.Group, name: string, props: T.MeshStandardMaterialParameters) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.color, 3))
    geo.setIndex(this.index)
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    const mat = new T.MeshStandardMaterial({ name, vertexColors: true, ...props })
    const m = new T.Mesh(geo, mat)
    m.name = 'campfire-' + name
    m.receiveShadow = true
    m.castShadow = true
    group.add(m)
    return m
  }
}

// Six indexed grids share edge points. A set of oblique cutting planes
// rounds the corners unevenly. UVs are continuous across all six sides.
function block(batch: Batch, steps: number, seed: number, place: (x: number, y: number, z: number) => void) {
  const rnd = sequence(seed),
    strip = steps + 1
  const poles = [],
    points = []
  for (let i = 0; i < 8; i++) {
    const n = vertex(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize()
    poles.push(n.multiplyScalar(0.7 + 0.34 * rnd()))
  }
  const exponent = (steps > 3 ? 3.2 : 5.1) + 2.9 * rnd(),
    s1 = 6 * rnd(),
    s2 = 6 * rnd(),
    s3 = 6 * rnd()
  const grid = new Int32Array(strip ** 3).fill(-1)
  const first = batch.p.length / 3
  const low = vertex(Infinity, Infinity, Infinity),
    high = vertex(-Infinity, -Infinity, -Infinity)
  const q = [0, 0, 0]
  for (let side = 0; side < 6; side++) {
    const a = side >> 1,
      b = (a + 1) % 3,
      c = (a + 2) % 3
    const face = []
    q[a] = side % 2 ? steps : 0
    for (let j = 0; j <= steps; j++)
      for (let i = 0; i <= steps; i++) {
        q[b] = i
        q[c] = j
        const index = q[0] + strip * (q[1] + strip * q[2])
        if (grid[index] < 0) {
          const x = (q[0] * 2) / steps - 1,
            y = (q[1] * 2) / steps - 1,
            z = (q[2] * 2) / steps - 1
          const p = vertex(x, y, z)
          let sum = Math.abs(x) ** exponent + Math.abs(y) ** exponent + Math.abs(z) ** exponent
          for (const pole of poles) sum += Math.max(0, p.dot(pole)) ** exponent
          p.multiplyScalar(sum ** (-1 / exponent))
          p.multiplyScalar(
            1 +
              0.046 * Math.sin(p.x * 7 + p.y * 6 + s1) * Math.cos(p.z * 9 + s2) +
              0.027 * Math.cos(12 * p.z + 4 * p.x + s3) * Math.sin(13 * p.y + 7 * p.x + s2),
          )
          p.y += 0.13 * p.x * Math.sin(s1) + 0.13 * p.z * Math.sin(s2)
          low.min(p)
          high.max(p)
          grid[index] = first + points.length
          points.push(p)
        }
        const idx = face.push(grid[index]) - 1
        if (i && j) {
          const a = face[idx - strip - 1],
            b = face[idx - strip],
            c = face[idx],
            d = face[idx - 1]
          if (side % 2) batch.join(a, b, c, d)
          else batch.join(a, d, c, b)
        }
      }
  }
  const size = high.sub(low)
  for (const p of points) {
    p.sub(low).divide(size).multiplyScalar(2).addScalar(-1)
    place(p.x, p.y, p.z)
  }
}

// Map the exposed part of a stone as a cap. Oblique facets continue
// downwards without the stretched stripes of a planar projection.
function cap(x: number, y: number, z: number) {
  const r = Math.hypot(x, z)
  return r < 0.00001 ? 1 : Math.atan2(r, y) / r
}
function stoneRing(batch: Batch, seed: number, high: boolean) {
  const r = sequence(seed ^ 7122759)
  const n = 21
  const sectors = Array.from({ length: n }, () => 0.6 + 0.86 * r())
  const turn = TAU / sectors.reduce((a, b) => a + b, 0)
  let a = -0.41
  for (let k = 0; k < n; k++) {
    const angle = sectors[k] * turn,
      mid = a + 0.5 * angle
    const rx = 0.5 * angle - 0.0045 - r() * 0.003
    const rz = 0.042 + 0.019 * r()
    const centre = 0.39 + rz + (0.124 - 2 * rz) * r()
    const h = 0.057 + 0.061 * r() + 0.014 * (sectors[k] - 1)
    const u = r(),
      v = r(),
      scale = 3.2 + 2 * r()
    const soot = 0.49 + 0.36 * r(),
      value = 0.26 + 0.41 * r(),
      warmth = 0.19 * (r() - 0.5)
    block(batch, high ? 11 : 6, seed ^ Math.imul(941, k + 61), (x, y, z) => {
      const theta = mid + x * rx,
        d = centre + rz * z
      // Relative to the hot centre, the inside is markedly sootier.
      const stain = 1 - soot * smooth(-0.18, 0.96, -z + 0.15 * y + 0.084 * Math.sin(x * 7 + y * 5))
      const fy = clamp((y + 0.82) / 1.82)
      const light = value * (0.13 + 0.87 * smooth(0, 0.46, fy)) * stain
      const px = d * Math.sin(theta),
        pz = d * Math.cos(theta),
        arc = cap(x, y, z)
      batch.add(
        px,
        fy * h,
        pz,
        u + x * rx * centre * scale * arc,
        v + z * rz * scale * arc,
        tint(light * (1 + warmth), light, light * (1 - 1.42 * warmth)),
      )
    })
    a += angle
  }
  return n
}

// The support under the lowest two logs is about 48 mm deep.
// The perimeter thins to a discontinuous grey skirt under the stones.
function height(x: number, z: number) {
  const r = Math.hypot(x, z),
    body = 1 - smooth(0.269, 0.422, r)
  const bumps =
    0.0024 * Math.sin(31 * x + 9 * z) * Math.cos(29 * z - 12 * x) +
    0.0016 * Math.cos(62 * z - 37 * x) +
    0.0012 * Math.sin(73 * x + 23 * z)
  return 0.0006 + body * (0.048 + bumps)
}

function ashBed(batch: Batch, high: boolean) {
  const n = high ? 136 : 92,
    rings = high ? 34 : 24
  const first = batch.add(0, height(0, 0), 0, 0.5, 0.5, tint(0.27))
  for (let j = 1; j <= rings; j++) {
    for (let i = 0; i < n; i++) {
      const theta = (TAU * i) / n
      const d =
        (0.423 * j) / rings +
        (0.0038 * Math.sin(25 * theta) + 0.002 * Math.cos(53 * theta)) * (j / rings) ** 6
      const x = Math.sin(theta) * d,
        z = Math.cos(theta) * d
      // Use a cold perimeter where the ash and support stones meet.
      const w = 0.39 + 0.13 * Math.sin(theta * 5 + 34 * d) + 0.1 * Math.cos(theta * 11 - 21 * d)
      const base = w * (0.93 - 0.73 * smooth(0.318, 0.419, d))
      const y = height(x, z)
      const k = batch.add(x, y, z, 0.5 + x * 1.14, 0.5 + z * 1.14, tint(base, base * 0.98, base * 0.93))
      const next = i + 1 < n ? k + 1 : k - n + 1
      if (j === 1) batch.index.push(first, k, next)
      else batch.join(k - n, k, next, next - n)
    }
  }
  const centre = batch.add(0, 0, 0, 0.5, 0.5, tint(0.12))
  const rim = centre - n
  for (let i = 0; i < n; i++) {
    const k = rim + i
    const x = batch.p[3 * k],
      z = batch.p[3 * k + 2]
    const b = batch.add(x, 0, z, 0.5 + x * 1.161, 0.5 + z * 1.161, tint(0.19))
    const next = i + 1 < n ? k + 1 : rim
    batch.join(k, b, next + n + 1, next)
    batch.index.push(centre, next + n + 1, b)
  }
}

function scatter(batches: Batch[], seed: number, high: boolean) {
  const rng = sequence(seed ^ 3011234)
  const chips = []
  const targets = high ? [136, 380, 1470] : [136, 240, 476]
  const counts = [0, 0, 0, 0, 0],
    contacts = []
  for (let tier = 0; tier < 3; tier++) {
    let made = 0
    for (let attempt = 0; attempt < targets[tier] * 12 && made < targets[tier]; attempt++) {
      const a = TAU * rng(),
        distance = Math.sqrt(rng()) * (tier === 0 ? 0.338 : tier === 1 ? 0.364 : 0.384)
      const x = Math.sin(a) * distance,
        z = Math.cos(a) * distance
      const radius = [0.012, 0.005, 0.0017][tier] * (1 + (tier === 2 ? 1.8 : 1.3) * rng())
      let clear = true
      for (const p of chips) {
        if ((x - p.x) ** 2 + (z - p.z) ** 2 < ((p.radius + radius) * 0.84) ** 2) {
          clear = false
          break
        }
      }
      if (!clear) continue
      chips.push({ x, z, radius })
      made++
    }
  }
  const bits = sequence(seed ^ 129638),
    breaks = sequence(seed ^ 4978119)
  for (const { x, z, radius: r } of chips) {
    const a = bits() * TAU,
      s = Math.sin(a),
      c = Math.cos(a)
    const distance = Math.hypot(x, z)
    const fine = r < 0.005
    const raw = bits(),
      crust = bits()
    const hot =
      (1 - smooth(0.238, 0.364, distance)) *
      (0.84 + 0.17 * Math.sin(x * 33 + z * 19) + 0.06 * Math.cos(46 * x - 12 * z))
    const index = raw < hot ? 1 + Math.floor(4 * bits()) : 0
    counts[index]++
    const batch = batches[index]
    const u = bits(),
      v = bits()
    const length = r * (1.09 + 0.44 * bits()),
      depth = r * (0.57 + 0.3 * bits())
    const free = smooth(
      0.026,
      0.073,
      Math.min(
        Math.abs(z - 0.147 + 0.114 * x),
        Math.abs(z + 0.137 + 0.082 * x),
        Math.hypot(x - 0.1, z - 0.287),
      ),
    )
    const taper = 0.13 + 0.39 * breaks(),
      bevel = (breaks() - 0.5) * 0.42
    const crush = fine ? 0.8 + 0.22 * breaks() : 0.53 + 0.48 * breaks()
    const rise =
      (fine ? 0.0013 : 0.003) +
      Math.min(r * 0.93, 0.022) * (0.51 + 0.48 * bits()) * (0.42 + 0.58 * free) * crush
    const value = index ? 0.27 + 0.5 * crust : crust < 0.55 ? 0.22 + 0.52 * crust : 0.77 + 0.23 * bits()
    const grain = (fine ? 6 : 4.4) + 1.7 * bits()
    contacts.push({ x, z, s, c, length, depth: depth * (1 - taper * 0.46) })
    const n = high ? (r > 0.012 ? 3 : r > 0.0046 ? 2 : 1) : r > 0.012 ? 2 : 1
    block(batch, n, Math.floor(1e8 * bits()), (px, py, pz) => {
      const along = length * px * (1 + bevel * pz - 0.08 * py)
      const across = depth * pz * (1 - 0.5 * taper * (1 + px) + bevel * py)
      const X = x + along * c + across * s,
        Z = z + across * c - along * s
      const base = height(X, Z)
      const cut = fine ? 1 : 1 - 0.25 * taper * (px + 1) + 0.15 * bevel * pz
      const lift = base + Math.max(-0.88 * base, (py * 0.95 + 0.05) * rise * cut)
      const shade = value * (0.45 + 0.53 * py),
        arc = cap(px, py, pz)
      batch.add(
        X,
        lift,
        Z,
        u + grain * along * arc,
        v - grain * across * arc,
        tint(shade, 0.975 * shade, (index ? 0.94 : 1) * shade),
      )
    })
  }
  return { counts, contacts }
}

/** Static, metre-scale fuel bed with four independent incandescent regions. */
export function buildBed({ quality = 'high', seed = 20261225 } = {}) {
  const group = new T.Group()
  group.name = 'Campfire · bed'
  const high = quality === 'high'
  const ring = new Batch(),
    ash = new Batch(),
    char = Array.from({ length: 5 }, () => new Batch())
  const stones = stoneRing(ring, seed, high)
  ashBed(ash, high)
  const { counts, contacts } = scatter(char, seed, high)
  const rock = bedSurface(seed, high, 'stone')
  const carbon = bedSurface(seed, high, 'charcoal')
  ring.build(group, 'stones', { ...rock, roughness: 0.93, normalScale: new T.Vector2(0.83, 0.83) })
  const grey = { ...carbon, emissiveMap: null, roughness: 0.97, normalScale: new T.Vector2(0.76, 0.76) }
  const under = ash.build(group, 'ash', {
    ...grey,
    normalScale: new T.Vector2(1.23, 1.23),
    emissive: 0xffffff,
  })
  under.material.emissiveMap = ashSurface(carbon, under.geometry, contacts)
  under.castShadow = false
  char[0].build(group, 'coals-cold', grey)
  const coals = char.slice(1).map(
    (batch, k) =>
      batch.build(group, 'coals-' + k, {
        ...carbon,
        roughness: 0.92,
        normalScale: new T.Vector2(0.64, 0.64),
        emissive: 0xffffff,
      }).material,
  )
  const metrics = {
    stones,
    fragments: counts.reduce((a, b) => a + b, 0),
    incandescent: counts.slice(1).reduce((a, b) => a + b, 0),
    triangles: group.children.reduce((a, b) => a + (b instanceof T.Mesh ? b.geometry.index.count / 3 : 0), 0),
  }
  group.userData = { ...metrics }
  function update({ time = 0, power = 1, lift = 0, heat = 0.5 } = {}) {
    under.material.emissiveIntensity =
      Math.max(0, power) * (0.76 + 0.26 * heat + 0.087 * Math.sin(0.85 * time))
    for (let i = 0; i < coals.length; i++) {
      const pulse =
        0.91 + 0.21 * Math.sin(time * (0.92 + 0.23 * i) + 2.39 * i) + 0.125 * Math.sin(time * 3.71 + 0.51 * i)
      const glow = (0.78 + 0.39 * heat + 0.19 * lift) * pulse
      coals[i].emissiveIntensity = Math.max(0, power) * (0.89 + 0.57 * i) * glow
    }
  }
  update()
  return { group, update, metrics }
}
