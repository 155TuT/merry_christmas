import {
  type Color,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Vector3,
  DataTexture,
  RepeatWrapping,
  LinearMipmapLinearFilter,
  LinearFilter,
} from 'three'

export function randomSequence(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// A single indexed batch for all the tubes in a trim. Ring normals are analytic;
// colour and connectivity do not change during deformation.
export function yarnBatch(count: number, rings: number, sides: number, turns: number) {
  const columns = sides + 1
  const n = count * rings * columns
  const geo = new BufferGeometry()
  const position = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage)
  const normal = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage)
  const color = new BufferAttribute(new Float32Array(n * 3), 3)
  const uv = new BufferAttribute(new Float32Array(n * 2), 2)
  geo.setAttribute('uv', uv)
  geo.setAttribute('position', position)
  geo.setAttribute('normal', normal)
  geo.setAttribute('color', color)
  const idx = []
  const cosine: number[] = [],
    sine: number[] = []
  for (let j = 0; j <= sides; j++) {
    cosine.push(Math.cos((2 * Math.PI * j) / sides))
    sine.push(Math.sin((2 * Math.PI * j) / sides))
  }
  for (let strand = 0; strand < count; strand++) {
    for (let row = 0; row < rings; row++) {
      const first = (strand * rings + row) * columns
      const v = (row / (rings - 1)) * turns
      for (let j = 0; j < columns; j++) uv.setXY(first + j, j / sides, v)
      if (row === rings - 1) continue
      for (let j = 0; j < sides; j++) {
        const a = first + j,
          b = a + 1
        idx.push(a, b, a + columns, b, b + columns, a + columns)
      }
    }
  }
  geo.setIndex(idx)
  const t = new Vector3(),
    u = new Vector3(),
    v = new Vector3()
  function strand(
    i: number,
    points: readonly Vector3[],
    axis: Vector3,
    radii: ArrayLike<number>,
    col: Color | null,
  ) {
    const p0 = i * columns * rings
    for (let r = 0; r < rings; r++) {
      const p = points[r]
      t.subVectors(points[Math.min(r + 1, rings - 1)], points[Math.max(r - 1, 0)]).normalize()
      v.crossVectors(t, r === 0 ? axis : u)
      if (v.lengthSq() < 1e-8) {
        v.set(0, 1, 0)
        if (Math.abs(t.y) > 0.8) v.set(0, 0, 1)
        v.cross(t)
      }
      v.normalize()
      u.crossVectors(v, t)
      const radius = radii[r]
      for (let j = 0; j < columns; j++) {
        const x = u.x * cosine[j] + v.x * sine[j],
          y = u.y * cosine[j] + v.y * sine[j],
          z = u.z * cosine[j] + v.z * sine[j]
        const q = p0 + r * columns + j
        position.setXYZ(q, p.x + radius * x, p.y + radius * y, p.z + radius * z)
        normal.setXYZ(q, x, y, z)
        if (col) color.setXYZ(q, col.r, col.g, col.b)
      }
    }
  }
  function flush() {
    position.needsUpdate = normal.needsUpdate = true
    geo.computeBoundingSphere()
  }
  return { geometry: geo, strand, flush }
}

// Periodic three-ply height field differentiated in yarn space. It remains
// continuous across both the tube seam and the loop around a knot.
export function twistNormal(size = 128) {
  const heights = new Float32Array(size * size)
  const rgba = new Uint8Array(size * size * 4)
  const rand = randomSequence(51)
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (2 * Math.PI * i) / size,
        y = (2 * Math.PI * j) / size
      const theta = 3 * x + 2 * y + 0.16 * Math.sin(x - 3 * y)
      const envelope = Math.sqrt(0.51 + 0.5 * Math.cos(theta))
      const detail =
        Math.sin(27 * x + 16 * y + 1.3 * Math.sin(theta * 2)) +
        0.7 * Math.cos(32 * x + 21 * y + 1.4 * Math.cos(theta)) +
        0.38 * Math.sin(4 * x - 3 * y)
      heights[j * size + i] = envelope + 0.019 * detail + 0.019 * (rand() - 0.5)
    }
  const h = (i: number, j: number) => heights[((j + size) % size) * size + ((i + size) % size)]
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const dx = (h(i - 1, j) - h(i + 1, j)) * size * 0.041
      const dy = (h(i, j - 1) - h(i, j + 1)) * size * 0.041
      const k = 127 / Math.hypot(dx, dy, 1),
        o = (j * size + i) * 4
      rgba[o] = Math.round(128 + k * dx)
      rgba[o + 1] = Math.round(128 + k * dy)
      rgba[o + 2] = Math.round(128 + k)
      rgba[o + 3] = 255
    }
  const t = new DataTexture(rgba, size, size)
  t.name = 'Three-ply yarn'
  t.wrapS = t.wrapT = RepeatWrapping
  t.generateMipmaps = true
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}
