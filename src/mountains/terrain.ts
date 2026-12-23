import { BufferAttribute, BufferGeometry } from 'three'
import type { Station, Joint } from './profiles.ts'

interface TerrainSpec {
  profile: readonly Station[]
  joints?: readonly Joint[]
  columns: number
  rows: number
  seed: number
  power: number
  sweep: number
  dip: number
  reliefScale: number
}

const RAD = Math.PI / 180
const CREST = 8
const saturate = (x: number) => Math.min(1, Math.max(0, x))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const cubic = (x: number) => x * x * (3 - 2 * x)

// A repeatable value lattice. This is only used during terrain construction.
const field = new Float32Array(65536)
for (let i = 0, s = 0x644f9ab; i < field.length; ++i) {
  s ^= s << 13
  s ^= s >>> 17
  s ^= s << 5
  field[i] = s / 2147483648
}

function n(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y)
  const a = i & 255,
    b = (i + 1) & 255
  const c = (j & 255) << 8,
    d = ((j + 1) & 255) << 8
  const f = cubic(x - i)
  return mix(mix(field[c + a], field[c + b], f), mix(field[d + a], field[d + b], f), cubic(y - j))
}

// Folded rock interrupted by an anisotropic drainage network. Long couloirs
// collect the snow shed by the buttresses between them. Coordinates are metres
// along the range and metres down the face.
function relief(x: number, y: number, dip: number) {
  const u = x + 51 * n(x * 0.005, y * 0.0045) + 9 * n(x * 0.019, y * 0.012)
  const v = y + 26 * n(x * 0.006 + 7, y * 0.008)
  const fold = n((u + v * 0.73) / 164, (v - u * 0.73) / 180)
  const run = Math.abs(n((u - v * 0.38) / 74, (v + u * 0.38) / 167))
  const flute = Math.abs(n((u + v * 0.22) / 29, (v - u * 0.22) / 73))
  const bed = Math.abs(n(u / 85, (v + dip * u) / 21))
  return (
    45 * fold +
    41 * (run - 0.32) +
    15 * (flute - 0.32) +
    10 * (bed - 0.32) +
    4 * n(u / 11, v / 18) +
    1.9 * n(u / 6, v / 7) +
    0.8 * n(x / 2.9, y / 3.6)
  )
}

function sampleStations(profile: readonly Station[], columns: number) {
  const start = profile[0][0],
    end = profile[profile.length - 1][0]
  const meanRadius = profile[Math.floor(profile.length / 2)][2]
  const stations: { angle: number; y: number; r: number; foot: number }[] = []
  let k = 1
  for (let i = 0; i <= columns; ++i) {
    const az = mix(start, end, i / columns)
    while (az > profile[k][0] && k < profile.length - 1) ++k
    const a = profile[k - 1],
      b = profile[k]
    const u = (az - a[0]) / (b[0] - a[0])
    stations.push({ angle: az * RAD, y: mix(a[1], b[1], u), r: mix(a[2], b[2], u), foot: mix(a[3], b[3], u) })
  }
  // Successive deposits bury the sharp ridges downhill. Smooth the radius
  // in metric space while retaining the surveyed angular crest heights.
  const radius = Math.ceil((111 * columns) / ((end - start) * RAD * meanRadius))
  return stations.map((point, i) => {
    let wt = 0,
      sumR = 0,
      sumY = 0,
      sumFoot = 0
    for (let j = Math.max(0, i - radius); j <= Math.min(columns, i + radius); ++j) {
      const w = cubic(1 - Math.abs(i - j) / radius)
      wt += w
      sumR += w * stations[j].r
      sumY += w * stations[j].y
      sumFoot += w * stations[j].foot
    }
    const r = sumR / wt
    return {
      angle: point.angle,
      x: point.angle * meanRadius,
      r,
      y: (point.y * r) / point.r,
      broad: sumY / wt,
      foot: sumFoot / wt,
    }
  })
}

function raiseRange({
  profile,
  columns,
  rows,
  seed,
  power,
  sweep,
  dip,
  reliefScale,
  joints = [],
}: TerrainSpec) {
  const stride = columns + 1
  const positions = new Float32Array(stride * (rows + 1) * 3)
  const shelter = new Int8Array(stride * (rows + 1))
  const stations = sampleStations(profile, columns)
  const radius = stations[columns / 2].r
  const cuts = joints.map(([from, y, to, bottom, width, depth]) => {
    const dx = (to - from) * RAD * radius,
      dy = bottom - y
    const length = Math.hypot(dx, dy)
    return { x: from * RAD * radius, y, ux: dx / length, uy: dy / length, length, width, depth }
  })
  for (let i = 0; i <= columns; ++i) {
    const station = stations[i]
    const x = station.x + seed * 117
    const height =
      station.y + 7 * n(x / 34, seed) + 4 * n(x / 13, seed) + 2 * n(x / 6, seed) + 0.9 * n(x / 2.7, seed)
    const divide = station.r + 9 * n(x / 62, seed + 1)
    const foot = station.foot + 18 * n(x / 50, seed + 2) + 9 * n(x / 14, seed + 2)
    const run = divide - foot
    const length = Math.sqrt(run * run + height * height)
    const dy = run / length,
      dr = height / length
    const angle = station.angle
    const exposure = saturate(height / 150)
    // Outwash fans locally push the waterline seaward. Leave the harbour
    // terrace open in the west for the village in front of its bluff.
    const fan =
      foot *
      0.11 *
      exposure *
      saturate((angle / RAD + 25) / 11) *
      saturate(0.34 + 0.84 * n(x / 106, seed + 9) + 0.39 * n(x / 31, seed + 3))
    for (let j = 0; j <= rows; ++j) {
      const at = 3 * (j * stride + i)
      const t = j < CREST ? (j - CREST) / CREST : (j - CREST) / (rows - CREST - 4)
      const slope = Math.max(0, t)
      // A full lee slope makes the watershed three-dimensional. Its lower
      // sampling rate is invisible from the inlet and its water reflection.
      const flank = j < CREST ? -t : Math.pow(Math.max(0, 1 - slope), power)
      const along = angle + sweep * RAD * slope
      const down = (t < 0 ? t * 0.64 : t) * 558
      const erosion =
        relief(x, down, dip) *
        reliefScale *
        exposure *
        cubic(Math.min(1, Math.abs(t) * 6, Math.max(0, (1 - t) * 3.2)))
      const talus = saturate(7 * (t - 0.74)) * exposure
      let shore = 0
      if (talus > 0) {
        // The tide reaches between fractured shelves and smaller boulders.
        // Taper the submerged edge to avoid leaving an exposed cut plane.
        const split = Math.max(0, n(x / 19, down / 21) - 0.13)
        const blocks = Math.max(0, n(x / 7, down / 10) - 0.27)
        shore =
          3.3 * n(x / 33, down / 20) +
          2.5 * n(x / 12, down / 13) +
          7.1 * split +
          4.7 * blocks +
          1.7 * n(x / 4, down / 6)
        shore *= saturate((rows - j) / 4)
      }
      let r = divide - t * run - erosion * dr - fan * cubic(saturate((t - 0.82) / 0.18))
      const erodedHeight = mix(height, station.broad, 0.86 * cubic(saturate(2 * t)))
      let h =
        (t < 0 ? mix(height, -12, flank) : Math.min(0, height) + Math.max(0, erodedHeight) * flank) +
        erosion * dy +
        talus * shore -
        Math.max(0, t - 0.96) * 140
      if (cuts.length && t > 0 && t < 1) {
        let incision = 0,
          drift = 0
        const meander = 7.1 * n(x / 28, down / 41) + 2.8 * n(x / 11, down / 13)
        for (let c = 0; c < cuts.length; ++c) {
          const cut = cuts[c]
          const dx = along * radius - cut.x,
            dz = h - cut.y
          const dist = Math.abs(dx * cut.uy - dz * cut.ux + meander)
          if (dist > cut.width) continue
          const phase = (dx * cut.ux + dz * cut.uy) / cut.length
          if (phase <= 0 || phase >= 1) continue
          const weight = (1 - dist / cut.width) * cubic(Math.min(1, 8 * phase, 8 * (1 - phase)))
          incision += cut.depth * weight
          drift += Math.sign(cut.depth) * weight
        }
        const fade = cubic(Math.min(1, t * 24, (1 - t) * 9))
        r += incision * dr * fade
        h -= incision * dy * fade
        shelter[j * stride + i] = Math.round(127 * Math.max(-1, Math.min(1, drift * fade)))
      }
      positions[at] = Math.sin(along) * r
      positions[at + 1] = h
      positions[at + 2] = -Math.cos(along) * r
    }
  }
  return { positions, shelter }
}

// Estimate slope and ambient occlusion on the *master* surface. LOD changes
// must not re-seed the weathering, or make snow jump across rock boundaries.
function analyse(positions: Float32Array, columns: number, rows: number) {
  const stride = columns + 1
  const weather = new Int8Array(stride * (rows + 1) * 4)
  for (let j = 0; j <= rows; ++j) {
    for (let i = 0; i <= columns; ++i) {
      const k = j * stride + i,
        p = 3 * k,
        w = 4 * k
      const u = p - (i === 0 ? 0 : 3),
        v = p + (i === columns ? 0 : 3)
      const a = p - (j === 0 ? 0 : 3 * stride),
        b = p + (j === rows ? 0 : 3 * stride)
      const ux = positions[v] - positions[u],
        uy = positions[v + 1] - positions[u + 1]
      const uz = positions[v + 2] - positions[u + 2]
      const vx = positions[b] - positions[a],
        vy = positions[b + 1] - positions[a + 1]
      const vz = positions[b + 2] - positions[a + 2]
      const nx = vy * uz - vz * uy,
        ny = vz * ux - vx * uz,
        nz = vx * uy - vy * ux
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-12)
      const horizon = 4
      const left = p - 3 * Math.min(horizon, i),
        right = p + 3 * Math.min(horizon, columns - i)
      const up = p - 3 * stride * Math.min(horizon, j),
        down = p + 3 * stride * Math.min(horizon, rows - j)
      const cx = positions[left] + positions[right] + positions[up] + positions[down] - 4 * positions[p]
      const cy =
        positions[left + 1] +
        positions[right + 1] +
        positions[up + 1] +
        positions[down + 1] -
        4 * positions[p + 1]
      const cz =
        positions[left + 2] +
        positions[right + 2] +
        positions[up + 2] +
        positions[down + 2] -
        4 * positions[p + 2]
      const curvature =
        ((cx * nx + cy * ny + cz * nz) * inv) /
        (horizon * Math.sqrt(ux * ux + uy * uy + uz * uz + vx * vx + vy * vy + vz * vz + 0.001))
      weather[w] = Math.round(127 * nx * inv)
      weather[w + 1] = Math.round(127 * ny * inv)
      weather[w + 2] = Math.round(127 * nz * inv)
      weather[w + 3] = Math.round(127 * Math.max(-1, Math.min(1, 2.2 * curvature)))
    }
  }
  return weather
}

// Connect a fine perimeter to a coarser interior without cracks. All three
// levels keep every vertex of the skyline and the shoreline.
function tessellate(columns: number, rows: number) {
  const stride = columns + 1
  const indexType = stride * (rows + 1) <= 65535 ? Uint16Array : Uint32Array
  const ranges = []
  const indices = new indexType(6 * columns * rows * 1.5)
  let count = 0
  for (const step of [4, 2, 1]) {
    const start = count
    for (let j = 0; j < rows; j += step) {
      const da = j === CREST || j === rows - 4 ? 1 : step
      const db = j + step === CREST || j + step === rows - 4 ? 1 : step
      const a = j * stride,
        b = (j + step) * stride
      let x = 0,
        y = 0
      while (x < columns || y < columns) {
        indices[count++] = a + x
        indices[count++] = b + y
        if (y === columns || (x < columns && x + 0.5 * da <= y + 0.5 * db)) {
          x += da
          indices[count++] = a + x
        } else {
          y += db
          indices[count++] = b + y
        }
      }
    }
    ranges.push({ start, count: count - start })
  }
  return { indices: indices.subarray(0, count), ranges }
}

export function buildTerrain(range: TerrainSpec) {
  const { columns, rows } = range
  const { positions, shelter } = raiseRange(range)
  const weather = analyse(positions, columns, rows)
  const { indices, ranges } = tessellate(columns, rows)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('shelter', new BufferAttribute(shelter, 1, true))
  geometry.setAttribute('weather', new BufferAttribute(weather, 4, true))
  geometry.setIndex(new BufferAttribute(indices, 1))
  geometry.setDrawRange(ranges[2].start, ranges[2].count)
  geometry.computeBoundingSphere()
  return { geometry, ranges }
}
