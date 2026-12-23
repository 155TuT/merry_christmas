import { bearing } from '../weather/wind.ts'

// kx, kz, omega, amplitude and phase. Gravity dominates the long waves,
// surface tension starts to matter at the short end of the spectrum.
const TAU = Math.PI * 2
export function mode(length: number, amplitude: number, degrees: number, phase: number) {
  const k = TAU / length,
    a = (degrees * TAU) / 360
  const omega = Math.sqrt((9.81 * k + (0.074 / 1025) * k * k * k) * Math.tanh(k * 14))
  return { kx: k * Math.sin(a), kz: k * Math.cos(a), omega, amplitude, phase }
}

// Calm winter swell inside the islands. Secondary oblique modes break up
// wave fronts travelling in from the sound. Length and height are in metres.
const train = (length: number, amplitude: number, spread: number, phase: number) =>
  mode(length, amplitude, bearing + spread, phase)
export const swell = [
  train(17.8, 0.024, 17, 3.64),
  train(12.6, 0.018, -21, 1.29),
  train(8.3, 0.014, -10, 5.91),
  train(6.2, 0.01, 3, 0.7),
  train(4.2, 0.008, 23, 2.6),
  train(3.1, 0.007, -17, 0.13),
  train(2.37, 0.0048, -28, 4.56),
  train(1.74, 0.0039, 12, 2.02),
  train(1.27, 0.0028, 19, 3.13),
  train(0.974, 0.0021, -4, 1.82),
]
// Local waves retain a directional spread. Gravity and capillarity set
// phase speed; only the short-lived roughness patches ride the gusts.
export const windSea = [
  train(0.816, 0.0017, -3, 1.46),
  train(0.648, 0.0014, -19, 3.76),
  train(0.479, 0.0013, 18, 4.86),
  train(0.38, 0.0009, 6, 2.96),
  train(0.295, 0.0008, -12, 5.55),
  train(0.22, 0.0007, 23, 0.46),
  train(0.149, 0.0004, -24, 1.53),
  train(0.098, 0.0003, 10, 5.77),
]
export const spectrum = [...swell, ...windSea]

// Each woven noise map samples M*(worldPosition - advection*windTravel).
// Keep M in column-major order, identical to the GLSL mat2 constructor.
type NoiseBand = [a: number, b: number, c: number, d: number, advection: number]
export const bands: NoiseBand[] = [
  [0.00086, -0.00088, 0.00071, 0.00107, 0.86],
  [0.0045, 0.0038, -0.006, 0.0048, 0.39],
  [0.04, 0, 0, 0.072, 0.29],
  [0.125, 0.118, -0.212, 0.255, 0.165],
  [0.0028, -0.0044, 0.0017, 0.0069, 0.34],
]
export function bandUV(i: number) {
  return (
    'mat2(' +
    bands[i]
      .slice(0, 4)
      .map((x) => x.toFixed(6))
      .join(',') +
    ')*p+uDrift[' +
    i +
    ']'
  )
}
export function updateDrift(displacement: { x: number; z: number }, drift: Float32Array) {
  const { x, z } = displacement
  for (let i = 0; i < bands.length; i++) {
    const [a, b, c, d, s] = bands[i]
    drift[2 * i] = (-s * (a * x + c * z)) % 1
    drift[2 * i + 1] = (-s * (b * x + d * z)) % 1
  }
}

export function seaLevel(x: number, z: number, t: number) {
  let h = 0
  for (const w of swell) h += w.amplitude * Math.sin(w.kx * x + w.kz * z - w.omega * t + w.phase)
  return h
}

// Each mode has a different period. Reduce its angle in double precision
// before the GPU sees it, so neither long sessions nor seeks lose frames.
export function createPhaseUniform(modes = spectrum) {
  const value = Float32Array.from(modes, (w) => w.phase)
  return {
    value,
    update(t: number) {
      for (let i = 0; i < modes.length; i++) {
        const w = modes[i]
        value[i] = (w.phase - w.omega * t) % TAU
      }
    },
  }
}

// Hulls, displaced vertices and wet stone all follow the same swell.
const f = (n: number) => n.toFixed(9)
export const swellGLSL = swell
  .map(
    ({ kx, kz, amplitude }, i) => `
  {
    const vec2 k=vec2(${f(kx)},${f(kz)});
    float ph=dot(p,k)+uPhase[${i}];
    float a=${f(amplitude)}*(1.-smoothstep(${f(57 + 3 * (9 - i))},${f(78 + 14 * (9 - i))},dist));
    wave+=sin(ph)*a;
  }`,
  )
  .join('\n')

// A short exposure integrates out the highest frequency slopes. The
// associated broadening stays in the unresolved specular lobe.
export const windGLSL = spectrum
  .map(
    ({ kx, kz, amplitude, omega }, i) => `
  {
    const vec2 k=vec2(${f(kx)},${f(kz)});
    float ph=dot(p,k)+uPhase[${i}];
    // Average the oscillation as it approaches the pixel footprint.
    vec2 spread=vec2(dot(dpdx,k),dot(dpdy,k));
    float resolve=exp2(-.139*dot(spread,spread));
    ${i < swell.length ? 'swell' : 'slope'}+=k*(${f(amplitude * Math.exp(-0.5 * (omega * 0.065) ** 2))}*resolve*cos(ph));
  }`,
  )
  .join('\n')
