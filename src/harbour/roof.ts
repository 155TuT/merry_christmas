import { type Batch, V, noise, smooth } from './geometry.ts'
import { Finish, seamPitch } from './materials.ts'

const LENGTH = 12.4,
  PANELS = Math.round(LENGTH / seamPitch)
const lobe = (x: number) => Math.exp(-x * x)

// Air spilling over the ridge scours the first courses. Accumulation
// farther down is limited by the wind around the gables and runoff. The
// two lowest tongues reach the eave. Elsewhere the sheet shows through.
function drift(s: number, t: number, sign: number) {
  const q = t * LENGTH + (sign < 0 ? 14.3 : 0)
  const swirl = noise(q * 0.73, s * 3.2) - 0.5
  const ripple = noise(q * 1.8 + swirl, s * 8.7) - 0.5
  const rough = noise(q * 5.9, s * 14 + swirl) - 0.5
  const bank = lobe((t - 0.34) / 0.112) + 0.91 * lobe((t - 0.84) / 0.095)
  const crest = 0.102 + 0.141 * lobe((t - 0.16) / 0.175) + 0.155 * lobe((t - 0.64) / 0.084)
  const toe = 0.843 + 0.246 * bank - 0.119 * lobe((t - 0.552) / 0.11)
  const wiggle = 0.246 * swirl + 0.134 * ripple + 0.075 * rough
  const edge = Math.min(
    s - crest + wiggle,
    toe - s + wiggle,
    2.4 * t - 0.041 - wiggle,
    2.48 * (1 - t) - 0.079 + wiggle,
    s - 0.047,
    2.4 * t - 0.06,
    2.4 * (1 - t) - 0.072,
  )
  const pocket = lobe((t - 0.19 + 0.09 * swirl) / 0.15) * lobe((s - 0.4 + 0.18 * ripple) / 0.28)
  const rippleTop = noise(q * 2.8 + swirl, s * 19 + ripple) - 0.5
  const cushion =
    0.074 +
    0.022 * bank +
    0.016 * s -
    0.052 * pocket +
    0.06 * swirl +
    0.055 * ripple +
    0.03 * rough +
    0.021 * rippleTop
  const depth = -0.015 + smooth((edge + 0.042) / 0.146) * cushion
  return { depth, edge }
}

// Folded, locked standing seams protect the fasteners underneath. The
// vertical laps use the same full profile at every detail level so the
// few exposed centimetres at the eave do not disappear at a distance.
const lock = [
  [-0.013, -0.005],
  [-0.004, 0.006],
  [-0.006, 0.022],
  [-0.004, 0.025],
  [0.005, 0.025],
  [0.006, 0.005],
  [0.014, -0.005],
]

export function roofPlane(batch: Batch, sign: number, halfSpan: number, ridge: number, eave: number) {
  const run = Math.hypot(halfSpan, ridge - eave)
  const nx = (ridge - eave) / run,
    ny = halfSpan / run
  const grids = []
  function sheet(s: number, z: number, depth: number) {
    const sag = s * (1 - s) * (0.019 + 0.012 * noise(z * 1.6, s * 4.2))
    return V(sign * (s * halfSpan + depth * nx), ridge + (eave - ridge) * s + depth * ny - sag, 0.2 - z)
  }
  // Use vertex grey for the amount of rime left on bare metal between
  // the tongues of snow. Both meshes sample the same windward boundary.
  function metal(s: number, z: number, d: number) {
    const { depth, edge } = drift(s, z / LENGTH, sign)
    batch.vertex(
      sheet(s, z, d),
      0xffffff,
      Finish.ROOF,
      z,
      s * run,
      smooth(0.6 + 9.8 * (depth - d) + 3.1 * Math.min(0, edge)),
    )
  }
  grids.push(
    batch.grid(16, PANELS * 4, (s, t) => {
      const z = t * LENGTH
      const spring = 0.003 * Math.sin((z / seamPitch) * Math.PI) * Math.sin(9.8 * s + z * 1.9)
      metal(s, z, spring)
    }),
  )
  const steps = sign > 0 ? 4 : 2
  for (let i = 1; i < PANELS; i++) {
    batch.grid(steps + 1, lock.length - 1, (_s, _t, k, j) => {
      const [w, d] = lock[j],
        z = i * seamPitch + w
      // Press the return flat into the folded hem over the last 45 mm.
      metal(k > steps ? 1 : 0.008 + (0.982 * k) / steps, z, k > steps ? -0.002 : d)
    })
  }

  // Independent snow surface: at thin spots individual ribs really emerge
  // through it. Turn the last four columns back under the rounded drip lip.
  const n = sign > 0 ? 60 : 32
  grids.push(
    batch.grid(n + 4, sign > 0 ? 196 : 96, (_u, t, i) => {
      const s = Math.min(1, i / n),
        z = t * LENGTH
      const { depth } = drift(s, t, sign)
      const roll = Math.max(0, (i - n) * 0.25)
      const p = sheet(s, z, depth)
      const lip = smooth(depth / 0.055)
      p.x += sign * (0.017 * Math.sin(Math.PI * roll) * lip - 0.014 * roll)
      p.y -= roll * (0.019 + Math.max(0, depth) * ny)
      const shade = (0.46 + 0.54 * smooth((depth + 0.026) / 0.105)) * (1 - 0.49 * roll)
      batch.vertex(p, 0xffffff, Finish.DRIFT, z, s * run + roll * 0.055, shade)
    }),
  )
  return grids
}
